/* 音乐网关 CC0 兜底：manifest 归一化、静态音频安全/Range、/fallback 与 /tracks 路由回归。 */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const assert = require("assert");
const GW = require(path.join(__dirname, "..", "deploy", "music-gateway", "server.js"));

let pass = 0, fail = 0;
function t(name, cond, extra){
  try{ assert.ok(cond, extra || ""); pass++; }
  catch(e){ fail++; console.log("FAIL:", name, extra ? "— " + extra : ""); }
}
function eq(name, a, b){
  let ok = false;
  try{ assert.deepStrictEqual(a, b); ok = true; }catch(e){}
  t(name, ok, ok ? "" : "a=" + JSON.stringify(a) + " b=" + JSON.stringify(b));
}

(async () => {
  /* ================= 1. 纯函数：文件名校验/类型/Range ================= */
  t("safeTrackFile 允许安全音频 basename",
    GW.safeTrackFile("rain.mp3") === "rain.mp3" &&
    GW.safeTrackFile("track_01-final.ogg") === "track_01-final.ogg" &&
    GW.safeTrackFile("TONE.WAV") === "TONE.WAV",
    "got " + GW.safeTrackFile("TONE.WAV"));
  const badFiles = [
    "", null, undefined, "manifest.json", "rain.mp4", "rain.js",
    "../secret.mp3", "a/b.mp3", "a\\b.mp3", "..mp3", "a..b.mp3",
    "%2e%2e%2fsecret.mp3", "%2e%2e%5csecret.mp3", "a%2fb.mp3",
    "%252e%252e%252fsecret.mp3", "rain.mp3\u0000"
  ];
  t("safeTrackFile 拒绝越界/编码穿越/非白名单后缀", badFiles.every(x => GW.safeTrackFile(x) === ""),
    JSON.stringify(badFiles.map(x => [x, GW.safeTrackFile(x)])));
  eq("contentTypeForTrack 音频 MIME", [
    GW.contentTypeForTrack("a.mp3"), GW.contentTypeForTrack("a.OGG"),
    GW.contentTypeForTrack("a.wav"), GW.contentTypeForTrack("a.txt")
  ], ["audio/mpeg", "audio/ogg", "audio/wav", ""]);
  eq("parseByteRange 无 Range 返回 null", GW.parseByteRange(null, 100), null);
  eq("parseByteRange 闭区间", GW.parseByteRange("bytes=0-9", 100), {start: 0, end: 9});
  eq("parseByteRange 开放结尾", GW.parseByteRange("bytes=10-", 100), {start: 10, end: 99});
  eq("parseByteRange 后缀范围", GW.parseByteRange("bytes=-10", 100), {start: 90, end: 99});
  eq("parseByteRange 超出末尾 clamp", GW.parseByteRange("bytes=90-999", 100), {start: 90, end: 99});
  eq("parseByteRange 后缀超过总长从 0 开始", GW.parseByteRange("bytes=-999", 100), {start: 0, end: 99});
  t("parseByteRange 非法范围标记 invalid",
    ["bytes=100-", "bytes=20-10", "bytes=0-1,3-4", "bytes=-0", "bytes=", "items=0-1"]
      .every(h => GW.parseByteRange(h, 100) && GW.parseByteRange(h, 100).invalid === true));
  t("parseByteRange size<=0 标记 invalid", GW.parseByteRange("bytes=0-0", 0).invalid === true);

  /* ================= 2. manifest 归一化 ================= */
  const both = GW.normalizeFallbackManifest([
    {id: "r1", title: " 雨夜\u0001 ", artist: " 曲库 ", mood: "雨夜", file: "rain.mp3"},
    {id: "g1", title: "古风", category: "古风", url: "/__music/tracks/gu.ogg"},
    {id: "g1", title: "重复 id", file: "dup.mp3"},
    {id: "noext", title: "无扩展", file: "bad.mp4"},
    {id: "escape1", title: "越界", file: "../secret.mp3"},
    {id: "escape2", title: "编码越界", url: "/__music/tracks/%2e%2e%2fsecret.mp3"},
    {id: "lic", title: "非 CC0", file: "rain.wav", license: "VIP"},
    {id: "", title: "从文件名派生 id", file: "derived.wav"},
    null, "x", []
  ]);
  t("manifest 支持数组并过滤非法条目", both.length === 3, "len=" + both.length);
  eq("manifest 字段归一化且固定 license=CC0", both[0], {
    id: "r1", title: "雨夜", artist: "曲库", mood: "雨夜",
    url: "/__music/tracks/rain.mp3", license: "CC0"
  });
  eq("manifest 支持 url 字段并映射到 /__music/tracks/", both[1], {
    id: "g1", title: "古风", artist: "", mood: "古风",
    url: "/__music/tracks/gu.ogg", license: "CC0"
  });
  t("manifest 缺 id 时从安全文件名派生", both[2].id === "derived" && both[2].url === "/__music/tracks/derived.wav");
  t("manifest 对象形式读取 tracks 数组",
    GW.normalizeFallbackManifest({tracks: [{id: "a", title: "A", file: "a.mp3"}]}).length === 1);
  eq("manifest 非数组/坏结构返回空数组", [
    GW.normalizeFallbackManifest(null),
    GW.normalizeFallbackManifest({}),
    GW.normalizeFallbackManifest({tracks: "bad"}),
    GW.normalizeFallbackManifest(123)
  ], [[], [], [], []]);

  let tmpRoot = "";
  for(const candidate of [os.tmpdir(), "/tmp", path.join(__dirname, "..")]){
    try{ tmpRoot = fs.mkdtempSync(path.join(candidate, "fsp-bgm-gw-")); break; }
    catch(e){}
  }
  if(!tmpRoot) throw new Error("no writable temp dir");
  const pubDir = path.join(tmpRoot, "public-tracks");
  fs.mkdirSync(pubDir, {recursive: true});
  const oldPublic = process.env.MUSIC_PUBLIC_DIR;
  process.env.MUSIC_PUBLIC_DIR = pubDir;
  try {
    /* ================= 3. 目录/读取 helper ================= */
    eq("loadFallbackTracks manifest 不存在返回 []", await GW.loadFallbackTracks(), []);
    fs.writeFileSync(path.join(pubDir, "manifest.json"), "{broken", "utf8");
    eq("loadFallbackTracks 坏 JSON 返回 []", await GW.loadFallbackTracks(), []);
    fs.writeFileSync(path.join(pubDir, "manifest.json"), JSON.stringify({
      tracks: [
        {id: "rain", title: "雨夜", artist: "CC0 曲库", mood: "雨夜", file: "rain.mp3"},
        {id: "tone", title: "温馨", artist: "CC0 曲库", mood: "温馨", file: "tone.wav"},
        {id: "bad", title: "越界", file: "../secret.mp3"}
      ]
    }), "utf8");
    const loaded = await GW.loadFallbackTracks();
    t("loadFallbackTracks 读取并归一化 manifest", loaded.length === 2 && loaded[0].url === "/__music/tracks/rain.mp3");
    t("resolveTrackPath 只允许 public-tracks 直属 basename",
      GW.resolveTrackPath(pubDir, "rain.mp3") === path.join(pubDir, "rain.mp3") &&
      GW.resolveTrackPath(pubDir, "../secret.mp3") === "" &&
      GW.resolveTrackPath(pubDir, "%2e%2e%2fsecret.mp3") === "" &&
      GW.resolveTrackPath(pubDir, "a/b.mp3") === "");

    /* ================= 4. 音频文件与 HTTP 路由 ================= */
    fs.writeFileSync(path.join(pubDir, "rain.mp3"), Buffer.from("0123456789"));
    fs.writeFileSync(path.join(pubDir, "tone.wav"), Buffer.from("RIFF"));
    fs.writeFileSync(path.join(tmpRoot, "secret.mp3"), Buffer.from("SECRET"));
    const server = http.createServer((req, res) => {
      try { GW.handle(req, res, new URL(req.url || "/", "http://localhost")); }
      catch (e) { if (!res.headersSent) { res.writeHead(500); res.end("err"); } }
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const base = "http://127.0.0.1:" + server.address().port;
    const get = (p, headers) => fetch(base + p, {headers: headers || {}});
    try {
      const fb = await get("/fallback");
      const fbJson = await fb.json();
      t("/fallback 无需 token 返回 200 与归一化曲目", fb.status === 200 && fbJson.ok === true &&
        Array.isArray(fbJson.tracks) && fbJson.tracks.length === 2 && fbJson.tracks[0].license === "CC0");
      t("/fallback 不暴露越界条目", fbJson.tracks.every(x => x.url.indexOf("/__music/tracks/") === 0 && x.url.indexOf("..") < 0));

      const full = await get("/tracks/rain.mp3");
      t("/tracks 200 返回音频与正确头", full.status === 200 &&
        full.headers.get("content-type") === "audio/mpeg" &&
        /public/.test(full.headers.get("cache-control") || "") &&
        full.headers.get("accept-ranges") === "bytes" &&
        full.headers.get("content-length") === "10" &&
        (await full.text()) === "0123456789");
      const wav = await get("/tracks/tone.wav");
      t("/tracks wav Content-Type 正确", wav.status === 200 && wav.headers.get("content-type") === "audio/wav" &&
        (await wav.text()) === "RIFF");

      const r1 = await get("/tracks/rain.mp3", {Range: "bytes=2-5"});
      t("/tracks Range 206 返回片段与 Content-Range",
        r1.status === 206 &&
        r1.headers.get("content-range") === "bytes 2-5/10" &&
        r1.headers.get("content-length") === "4" &&
        r1.headers.get("accept-ranges") === "bytes" &&
        (await r1.text()) === "2345");
      const r2 = await get("/tracks/rain.mp3", {Range: "bytes=-3"});
      t("/tracks 后缀 Range 206", r2.status === 206 &&
        r2.headers.get("content-range") === "bytes 7-9/10" && (await r2.text()) === "789");
      const r3 = await get("/tracks/rain.mp3", {Range: "bytes=8-"});
      t("/tracks 开放结尾 Range 206", r3.status === 206 &&
        r3.headers.get("content-range") === "bytes 8-9/10" && (await r3.text()) === "89");
      const r416 = await get("/tracks/rain.mp3", {Range: "bytes=20-30"});
      t("/tracks 非法 Range 返回 416 与 Content-Range */size",
        r416.status === 416 && r416.headers.get("content-range") === "bytes */10");

      const badPaths = [
        "/tracks/%2e%2e%2fsecret.mp3",
        "/tracks/..%2Fsecret.mp3",
        "/tracks/..%5Csecret.mp3",
        "/tracks/sub/rain.mp3",
        "/tracks/manifest.json",
        "/tracks/missing.mp3",
        "/tracks/rain.mp4"
      ];
      let leak = false;
      for (const p of badPaths) {
        const r = await get(p);
        const body = await r.text();
        if (r.status !== 404) t("/tracks 拒绝 " + p, false, "status=" + r.status);
        else if (body.includes(tmpRoot) || body.includes(pubDir) || body.includes("SECRET")) leak = true;
      }
      t("/tracks 越界/穿越/非白名单后缀全部 404 且不泄露内部路径", !leak);

      fs.writeFileSync(path.join(pubDir, "manifest.json"), "{broken", "utf8");
      const fbBad = await get("/fallback");
      const fbBadJson = await fbBad.json();
      t("/fallback 坏文件返回 200 {ok:true,tracks:[]}", fbBad.status === 200 &&
        fbBadJson.ok === true && Array.isArray(fbBadJson.tracks) && fbBadJson.tracks.length === 0);
      fs.rmSync(path.join(pubDir, "manifest.json"));
      const fbMissing = await get("/fallback");
      const fbMissingJson = await fbMissing.json();
      t("/fallback 缺失文件返回 200 {ok:true,tracks:[]}", fbMissing.status === 200 &&
        fbMissingJson.ok === true && Array.isArray(fbMissingJson.tracks) && fbMissingJson.tracks.length === 0);
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  } finally {
    if (oldPublic === undefined) delete process.env.MUSIC_PUBLIC_DIR;
    else process.env.MUSIC_PUBLIC_DIR = oldPublic;
    fs.rmSync(tmpRoot, {recursive: true, force: true});
  }

  t("网关仓库占位 manifest 存在且为合法 JSON",
    (() => {
      try{
        const raw = fs.readFileSync(path.join(__dirname, "..", "deploy", "music-gateway", "public-tracks", "manifest.json"), "utf8");
        const j = JSON.parse(raw);
        return Array.isArray(j.tracks);
      }catch(e){ return false; }
    })());

  console.log(`bgm_gateway: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.error("bgm_gateway crashed:", e && e.stack || e);
  process.exit(1);
});
