/* fspk_share.js 打磨专项回归（边界、类型安全、异常不泄漏 token、异步桥、浏览器分支） */
"use strict";

const S = require("../www/js/fspk_share.js");

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const eq = (n, a, b) => t(n + " (got " + JSON.stringify(a) + ", want " + JSON.stringify(b) + ")",
  JSON.stringify(a) === JSON.stringify(b));

async function expectReject(name, fn, code){
  let err = null;
  try { await fn(); } catch (e) { err = e; }
  t(name + (err ? " (got code=" + err.code + ", msg=" + err.message + ")" : " (resolved instead of rejecting)"),
    !!err && (!code || err.code === code));
  return err;
}

function makeChunkBridge(){
  const calls = { begin: [], write: [], end: [], share: [], abort: [] };
  let buf = Buffer.alloc(0);
  const bridge = {
    fspkPackBegin(name, total){ calls.begin.push({ name, total }); return "tok-1"; },
    fspkPackWrite(tok, b64){
      const raw = Buffer.from(b64, "base64");
      calls.write.push({ tok, len: b64.length, size: raw.length });
      buf = Buffer.concat([buf, raw]);
      return true;
    },
    fspkPackEnd(tok){ calls.end.push(tok); return true; },
    fspkPackShare(name){ calls.share.push(name); },
    fspkPackAbort(tok){ calls.abort.push(tok); }
  };
  return { bridge, calls, assembled: () => buf };
}

(async () => {
  const small = new Uint8Array([1, 2, 3, 4]);

  /* ── P1: deliver() 中 opts.fileName 必须走 sanitizeFileName ── */
  {
    const fb = makeChunkBridge();
    await expectReject("P1: opts.fileName 含 ../ 被拒",
      () => S.deliver(fb.bridge, "safe.fusheng.zip", small, { fileName: "../../evil.fusheng.zip" }),
      "E_BAD_FILENAME");
    eq("P1: opts.fileName 含 ../ 不调 begin", fb.calls.begin.length, 0);

    await expectReject("P1: opts.fileName 含 / 被拒",
      () => S.deliver(fb.bridge, "safe.fusheng.zip", small, { fileName: "sub/evil.fusheng.zip" }),
      "E_BAD_FILENAME");

    await expectReject("P1: opts.fileName 超长被拒",
      () => S.deliver(fb.bridge, "safe.fusheng.zip", small, { fileName: "a".repeat(130) + ".fusheng.zip" }),
      "E_BAD_FILENAME");

    await expectReject("P1: opts.fileName 非字符串被拒",
      () => S.deliver(fb.bridge, "safe.fusheng.zip", small, { fileName: 12345 }),
      "E_BAD_FILENAME");

    const r = await S.deliver(fb.bridge, "safe.fusheng.zip", small, { fileName: "中文名" });
    eq("P1: opts.fileName 中文名被清洗并补后缀", r.fileName, "___.fusheng.zip");
    eq("P1: 传给 begin 的是清洗后的文件名", fb.calls.begin[0].name, "___.fusheng.zip");

    const r2 = await S.deliver(fb.bridge, "fallback.fusheng.zip", small, { fileName: "" });
    eq("P1: opts.fileName 为空串时回退 fileName", r2.fileName, "fallback.fusheng.zip");
  }

  /* ── P2: sanitizeFileName 与 packFileNameFor 边界漏洞 ── */
  {
    eq("P2: 尾随点号 foo. 不会拼出含 .. 的非法名", S.sanitizeFileName("foo."), null);
    eq("P2: 尾随点号 foo.fusheng. 不会拼出含 .. 的非法名", S.sanitizeFileName("foo.fusheng."), null);
    eq("P2: 裸后缀 .zip 拒（不得生成隐藏空基名 .fusheng.zip）", S.sanitizeFileName(".zip"), null);
    eq("P2: 裸后缀 .fusheng 拒", S.sanitizeFileName(".fusheng"), null);
    eq("P2: 裸后缀 .fusheng.zip 拒", S.sanitizeFileName(".fusheng.zip"), null);
    eq("P2: 裸后缀 .FUSHENG.ZIP 拒", S.sanitizeFileName(".FUSHENG.ZIP"), null);
    eq("P2: 裸组合 .zip.fusheng 拒", S.sanitizeFileName(".zip.fusheng"), null);

    eq("P2: packFileNameFor(null) 拒", S.packFileNameFor(null), null);
    eq("P2: packFileNameFor(undefined) 拒", S.packFileNameFor(undefined), null);
    eq("P2: packFileNameFor('') 拒", S.packFileNameFor(""), null);
    eq("P2: packFileNameFor(123) 拒", S.packFileNameFor(123), null);
    eq("P2: packFileNameFor({}) 拒", S.packFileNameFor({}), null);
    let noProtoRes = "THREW";
    try { noProtoRes = S.packFileNameFor(Object.create(null)); } catch (e) { noProtoRes = "THREW:" + e.name; }
    eq("P2: packFileNameFor(Object.create(null)) 不崩且返回 null", noProtoRes, null);

    for (const sample of ["ava.qinganlu", "清安录", "ava.zip", "ava.fusheng", "a-b_1.2"]) {
      const out = S.sanitizeFileName(sample);
      t("P2: 幂等与无 .. 不变量 (" + sample + " -> " + out + ")",
        typeof out === "string" && out.indexOf("..") < 0 && S.sanitizeFileName(out) === out);
    }
  }

  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("UNCAUGHT", e); process.exit(1); });
