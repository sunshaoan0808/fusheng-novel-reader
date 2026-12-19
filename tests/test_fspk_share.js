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

  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("UNCAUGHT", e); process.exit(1); });
