/* test_fspk_zip.js — fspk_zip.js 专项打磨回归（压缩适配层 / 写端边界 / 容器校验 / 并发配额 / 原型污染） */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const zlib = require("zlib");
const M = require("../www/js/fspk_manifest.js");
const Z = require("../www/js/fspk_zip.js");

let pass = 0, fail = 0;
function t(name, cond){
  if(cond){ pass++; }
  else { fail++; console.error("FAIL:", name); }
}
function eq(name, a, b){
  const sa = JSON.stringify(a), sb = JSON.stringify(b);
  if(sa === sb){ pass++; }
  else { fail++; console.error("FAIL:", name, "\n  got:", sa, "\n  exp:", sb); }
}
async function expectErr(name, fn, code){
  try {
    await fn();
    t(name + " [未拒]", false);
  } catch(e) {
    const ok = !!e && e.name === "FspkZipError" && e.code === code;
    if(ok) pass++;
    else { fail++; console.error("FAIL:", name, "\n  got:", e && e.name, e && e.code, e && e.message, "\n  exp: FspkZipError", code); }
  }
}

const bytes = s => new TextEncoder().encode(s);
const manifestSrc = fs.readFileSync(path.join(__dirname, "../www/js/fspk_manifest.js"), "utf8");
const zipSrc = fs.readFileSync(path.join(__dirname, "../www/js/fspk_zip.js"), "utf8");

function loadBrowserZip(overrides){
  const ctx = Object.assign({
    TextEncoder, TextDecoder, Uint8Array, Uint32Array, Uint16Array, Int32Array,
    DataView, ArrayBuffer, Promise, Math, Error, RangeError, TypeError,
    String, Array, Object, console, setTimeout,
    CompressionStream: typeof CompressionStream !== "undefined" ? CompressionStream : undefined,
    DecompressionStream: typeof DecompressionStream !== "undefined" ? DecompressionStream : undefined
  }, overrides || {});
  ctx.window = ctx;
  vm.runInNewContext(manifestSrc, ctx);
  vm.runInNewContext(zipSrc, ctx);
  return { ctx, Z: ctx.FSPK_ZIP, M: ctx.FSPK_MANIFEST };
}

(async () => {
  /* ============ 1. 压缩/解压适配层边界 ============ */
  const comp11 = new Uint8Array(zlib.deflateRawSync(Buffer.from("hello world"))); // 11 bytes
  const comp1 = new Uint8Array(zlib.deflateRawSync(Buffer.from("A")));            // 1 byte
  const comp0 = new Uint8Array(zlib.deflateRawSync(Buffer.alloc(0)));             // 0 bytes

  /* 1a. Node defaultInflateRaw 严格遵守 maxOut（不允许多 1 字节） */
  eq("defaultInflateRaw 恰好等于 maxOut 允许", (await Z.defaultInflateRaw(comp11, 11)).length, 11);
  eq("defaultInflateRaw 0 字节且 maxOut=0 允许", (await Z.defaultInflateRaw(comp0, 0)).length, 0);
  await expectErr("defaultInflateRaw 超 maxOut 1 字节即拒 (11>10)", () => Z.defaultInflateRaw(comp11, 10), "E_SIZE_EXCEEDED");
  await expectErr("defaultInflateRaw maxOut=0 但产出 1 字节即拒", () => Z.defaultInflateRaw(comp1, 0), "E_SIZE_EXCEEDED");
  await expectErr("defaultInflateRaw maxOut<0 立即拒", () => Z.defaultInflateRaw(comp0, -1), "E_SIZE_EXCEEDED");
  eq("defaultInflateRaw 未传 maxOut 时正常解压", (await Z.defaultInflateRaw(comp11)).length, 11);

  /* 1b. 浏览器 DecompressionStream 错误一律包成 FspkZipError("E_INFLATE") */
  if(typeof DecompressionStream !== "undefined"){
    const { Z: BZ } = loadBrowserZip();
    const bigRaw = bytes("A".repeat(40000));
    const bigComp = await BZ.defaultDeflateRaw(bigRaw);
    eq("浏览器路径 deflate/inflate 往返", (await BZ.defaultInflateRaw(bigComp, bigRaw.length)).length, bigRaw.length);
    await expectErr("浏览器路径超 maxOut 报 E_SIZE_EXCEEDED", () => BZ.defaultInflateRaw(bigComp, 100), "E_SIZE_EXCEEDED");
    await expectErr("浏览器路径 maxOut<0 报 E_SIZE_EXCEEDED", () => BZ.defaultInflateRaw(bigComp, -1), "E_SIZE_EXCEEDED");

    const trunc = bigComp.subarray(0, Math.max(1, bigComp.length - 5));
    await expectErr("浏览器路径截断流报 FspkZipError(E_INFLATE)", () => BZ.defaultInflateRaw(trunc, bigRaw.length), "E_INFLATE");

    const trailing = new Uint8Array(bigComp.length + 5);
    trailing.set(bigComp);
    trailing.set([0xde, 0xad, 0xbe, 0xef, 0x00], bigComp.length);
    await expectErr("浏览器路径尾部脏字节报 FspkZipError(E_INFLATE)", () => BZ.defaultInflateRaw(trailing, bigRaw.length), "E_INFLATE");
  }

  /* 1c. streamAll：写端/close 失败不得静默吞掉；cancel 拒绝不得触发 unhandledRejection 且调用 w.abort */
  {
    const unhandled = [];
    const onUnhandled = r => unhandled.push(r);
    process.on("unhandledRejection", onUnhandled);
    try {
      let aborted = false;
      const makeFakeStream = (closeRejects, cancelRejects) => ({
        writable: {
          getWriter(){
            return {
              write(){ return Promise.resolve(); },
              close(){ return closeRejects ? Promise.reject(new Error("close failed")) : Promise.resolve(); },
              abort(){ aborted = true; return Promise.reject(new Error("abort rejected")); }
            };
          }
        },
        readable: {
          getReader(){
            let step = 0;
            return {
              read(){
                if(step++ === 0) return Promise.resolve({ done: false, value: new Uint8Array([1, 2, 3]) });
                return Promise.resolve({ done: true });
              },
              cancel(){ return cancelRejects ? Promise.reject(new Error("cancel rejected")) : Promise.resolve(); }
            };
          }
        }
      });

      const { Z: BZ1 } = loadBrowserZip({
        DecompressionStream: function(){ return makeFakeStream(true, false); }
      });
      await expectErr("streamAll 写端 close 拒绝不静默吞错", () => BZ1.defaultInflateRaw(new Uint8Array([1]), 10), "E_INFLATE");

      const { Z: BZ2 } = loadBrowserZip({
        DecompressionStream: function(){ return makeFakeStream(false, true); }
      });
      await expectErr("streamAll 超 maxOut 报 E_SIZE_EXCEEDED", () => BZ2.defaultInflateRaw(new Uint8Array([1]), 2), "E_SIZE_EXCEEDED");
      await new Promise(r => setTimeout(r, 30));
      t("streamAll 超 maxOut 调用 w.abort", aborted === true);
      eq("streamAll cancel/abort 拒绝无 unhandledRejection", unhandled.length, 0);
    } finally {
      process.removeListener("unhandledRejection", onUnhandled);
    }
  }

  /* 1d. 旧 WebView 有 CompressionStream/DecompressionStream 但不支持 deflate-raw 时优雅降级/规范报错 */
  {
    const unsupported = function(fmt){ throw new TypeError("Unsupported format: " + fmt); };
    const { Z: BZ } = loadBrowserZip({
      CompressionStream: unsupported,
      DecompressionStream: unsupported
    });
    eq("CompressionStream 不支持 deflate-raw 时返回 null 退回 store", await BZ.defaultDeflateRaw(bytes("abc")), null);
    const zbytes = await BZ.writeZip([
      { path: "manifest.json", data: "{}" },
      { path: "data/a.txt", data: "x".repeat(500) }
    ]);
    const opened = BZ.openZip(zbytes);
    eq("不支持 deflate-raw 时 writeZip 自动退回 store", opened.entries[1].method, 0);
    await expectErr("DecompressionStream 不支持 deflate-raw 时拒 E_NO_INFLATE",
      () => BZ.defaultInflateRaw(comp11, 11), "E_NO_INFLATE");
  }

  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("UNCAUGHT", e); process.exit(1); });
