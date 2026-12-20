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
    /* 完整流之后的尾部脏字节是否报错由宿主 DecompressionStream 决定：Node 20 容忍，
     * Node 24 报错（CI 用 Node 20，本机常用新版）。两种都算通过：报错必须是 E_INFLATE；
     * 被容忍时解出的内容必须与原文逐字节一致（脏字节不得进入输出）。 */
    try {
      const out = await BZ.defaultInflateRaw(trailing, bigRaw.length);
      eq("浏览器路径尾部脏字节被宿主容忍时，输出与原文一致",
        out.length === bigRaw.length && Buffer.compare(Buffer.from(out), Buffer.from(bigRaw)) === 0, true);
    } catch(e) {
      if(!!e && e.name === "FspkZipError" && e.code === "E_INFLATE") pass++;
      else { fail++; console.error("FAIL: 浏览器路径尾部脏字节应报 FspkZipError(E_INFLATE)\n  got:", e && e.name, e && e.code, e && e.message); }
    }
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

  /* ============ 2. writeZip 空值 / 总解压限额 / deflateRaw 返回类型 ============ */
  {
    /* 2a. 空/非对象条目一律抛 FspkZipError 而非原始 TypeError */
    await expectErr("writeZip 首条目为 null 抛 FspkZipError", () => Z.writeZip([null]), "bad_input");
    await expectErr("writeZip 后续条目为 null 抛 FspkZipError",
      () => Z.writeZip([{ path: "manifest.json", data: "{}" }, null]), "bad_input");
    await expectErr("writeZip 后续条目为 undefined 抛 FspkZipError",
      () => Z.writeZip([{ path: "manifest.json", data: "{}" }, undefined]), "bad_input");

    /* 2b. 写端校验 LIMITS.UNZIPPED_TOTAL (60MB)：高压缩比 8×8MB=64MB 不得写出不可读包 */
    const eightMB = new Uint8Array(M.LIMITS.FILE_BYTES); // 全 0，压缩极小
    const overEntries = [{ path: "manifest.json", data: "{}" }];
    for(let i = 0; i < 8; i++) overEntries.push({ path: "data/z" + i + ".bin", data: eightMB });
    await expectErr("writeZip 总解压字节超 60MB 即拒 E_TOTAL_TOO_LARGE",
      () => Z.writeZip(overEntries), "E_TOTAL_TOO_LARGE");

    /* 2c. 注入 deflateRaw 返回 ArrayBuffer 时正确走 deflate（不因 d.length===undefined 退回 store） */
    const textRaw = "A".repeat(1000);
    const abZip = await Z.writeZip(
      [{ path: "manifest.json", data: "{}" }, { path: "data/a.txt", data: textRaw }],
      {
        deflateRaw: async b => {
          const u = await Z.defaultDeflateRaw(b);
          return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength); // 纯 ArrayBuffer
        }
      }
    );
    const abOpened = Z.openZip(abZip);
    eq("deflateRaw 返回 ArrayBuffer 正常采用 deflate(method=8)", abOpened.entries[1].method, 8);
    eq("deflateRaw 返回 ArrayBuffer 解压还原一致",
      new TextDecoder().decode(await abOpened.extract("data/a.txt")), textRaw);

    /* 2d. 注入 deflateRaw 返回 Uint16Array（元素数<raw.length 但字节数>raw.length）必须按字节数退回 store */
    const raw10 = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]); // 10 bytes
    const u16Zip = await Z.writeZip(
      [{ path: "manifest.json", data: "{}" }, { path: "data/b.bin", data: raw10 }],
      { deflateRaw: async () => new Uint16Array(6) } // length=6 < 10，但 byteLength=12 > 10
    );
    const u16Opened = Z.openZip(u16Zip);
    eq("deflateRaw 返回 Uint16Array 按 byteLength 比较并退回 store", u16Opened.entries[1].method, 0);
    eq("退回 store 后内容还原一致", Array.from(await u16Opened.extract("data/b.bin")), Array.from(raw10));
  }

  /* ============ 3. openZip 容器结构校验（EOCD 注释/尾脏数据、CD 边界与 diskStart、本地头一致性） ============ */
  {
    const baseZip = await Z.writeZip([
      { path: "manifest.json", data: "{\"ok\":1}" },
      { path: "data/hello.txt", data: "hello ".repeat(50) }
    ]);

    /* 3a. 合法 zip 注释内含 PK\x05\x06 伪签名：必须跳过伪签名找到真 EOCD */
    const comment = new Uint8Array([
      0x61, 0x62, 0x50, 0x4b, 0x05, 0x06, 0x01, 0x00, 0x02, 0x00,
      0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
      0x00, 0x00, 0x00, 0x00, 0x7a, 0x7a
    ]);
    const withComment = new Uint8Array(baseZip.length + comment.length);
    withComment.set(baseZip, 0);
    new DataView(withComment.buffer).setUint16(baseZip.length - 2, comment.length, true);
    withComment.set(comment, baseZip.length);
    let commentOk = false;
    try {
      const r = await Z.readZip(withComment);
      commentOk = new TextDecoder().decode(r.files["manifest.json"]) === "{\"ok\":1}";
    } catch(e) { commentOk = false; }
    t("合法 zip 注释含 PK\\x05\\x06 时可正常打开并解压", commentOk);

    /* 3b. EOCD 后追加未声明尾部脏字节（commentLen=0 但有尾部字节）应拒 E_NOT_ZIP */
    const withTrailing = new Uint8Array(baseZip.length + 8);
    withTrailing.set(baseZip, 0);
    withTrailing.set([0xde, 0xad, 0xbe, 0xef, 1, 2, 3, 4], baseZip.length);
    await expectErr("EOCD 后含未声明尾部脏数据应拒 E_NOT_ZIP", () => Z.openZip(withTrailing), "E_NOT_ZIP");

    /* 3c. EOCD 中 cdSize 造假偏小（小于实际中央目录条目总长）应拒 E_CORRUPT */
    const smallCd = baseZip.slice();
    new DataView(smallCd.buffer).setUint32(smallCd.length - 22 + 12, 10, true);
    await expectErr("EOCD cdSize 偏小应拒 E_CORRUPT", () => Z.openZip(smallCd), "E_CORRUPT");

    /* 3d. EOCD 中 cdSize 偏大（CD 与 EOCD 之间含未解析填充字节，p !== cdEnd）应拒 E_CORRUPT */
    const eoOff = baseZip.length - 22;
    const origCdSize = new DataView(baseZip.buffer).getUint32(eoOff + 12, true);
    const paddedCd = new Uint8Array(baseZip.length + 4);
    paddedCd.set(baseZip.subarray(0, eoOff), 0);
    paddedCd.set([0, 0, 0, 0], eoOff);
    paddedCd.set(baseZip.subarray(eoOff), eoOff + 4);
    new DataView(paddedCd.buffer).setUint32(paddedCd.length - 22 + 12, origCdSize + 4, true);
    await expectErr("EOCD cdSize 偏大含多余字节应拒 E_CORRUPT", () => Z.openZip(paddedCd), "E_CORRUPT");

    /* 3e. 中央目录项 diskNumberStart 非 0 拒 E_MULTIDISK；0xFFFF 拒 E_ZIP64 */
    const cdOff = new DataView(baseZip.buffer).getUint32(eoOff + 16, true);
    const cdMulti = baseZip.slice();
    new DataView(cdMulti.buffer).setUint16(cdOff + 34, 1, true);
    await expectErr("中央目录 diskStart=1 拒 E_MULTIDISK", () => Z.openZip(cdMulti), "E_MULTIDISK");
    const cdZ64 = baseZip.slice();
    new DataView(cdZ64.buffer).setUint16(cdOff + 34, 0xFFFF, true);
    await expectErr("中央目录 diskStart=0xFFFF 拒 E_ZIP64", () => Z.openZip(cdZ64), "E_ZIP64");

    /* 3f. 本地头加密位与本地头压缩方式不一致 */
    const lhEnc = baseZip.slice();
    new DataView(lhEnc.buffer).setUint16(6, 0x0801, true); // 首条目 manifest 本地头置加密位
    await expectErr("本地头置加密位拒 E_ENCRYPTED", () => Z.openZip(lhEnc).extract("manifest.json"), "E_ENCRYPTED");
    const lhMethod = baseZip.slice();
    new DataView(lhMethod.buffer).setUint16(8, 8, true); // CD 声明 store(0)，本地头篡改为 deflate(8)
    await expectErr("本地头压缩方式与中央目录不一致拒 E_CORRUPT", () => Z.openZip(lhMethod).extract("manifest.json"), "E_CORRUPT");
  }

  /* ============ 4. extractEntry 60MB 总量并发竞态与错误码 ============ */
  {
    const eightMB = new Uint8Array(M.LIMITS.FILE_BYTES); // 8MB 全 0，deflate 后仅 ~8KB
    const fiveMB = new Uint8Array(5 * 1024 * 1024);
    const bigZip = await Z.writeZip([
      { path: "manifest.json", data: "{}" },
      { path: "data/big.bin", data: eightMB },
      { path: "data/store5m.bin", data: fiveMB, store: true }
    ]);

    /* 4a. 顺序解压到 56MB（剩余 4MB < 条目 8MB / 5MB）必须报 E_TOTAL_TOO_LARGE 且不调用 inflate */
    let inflateCount = 0;
    const zSeq = Z.openZip(bigZip, {
      inflateRaw: async (b, maxOut) => { inflateCount++; return Z.defaultInflateRaw(b, maxOut); }
    });
    for(let i = 0; i < 7; i++) await zSeq.extract("data/big.bin");
    eq("顺序解压 7×8MB 后累计 56MB", zSeq.extractedBytes(), 7 * M.LIMITS.FILE_BYTES);
    const callsBefore = inflateCount;
    await expectErr("余量 4MB 再抽 8MB deflate 条目应报 E_TOTAL_TOO_LARGE",
      () => zSeq.extract("data/big.bin"), "E_TOTAL_TOO_LARGE");
    eq("余量不足时提前拦截，不触发 inflate", inflateCount, callsBefore);
    await expectErr("余量 4MB 再抽 5MB store 条目应报 E_TOTAL_TOO_LARGE",
      () => zSeq.extract("data/store5m.bin"), "E_TOTAL_TOO_LARGE");

    /* 4b. 并发 Promise.all 10×8MB：在途预留必须把并发解压压在 ≤60MB（最多 7 个进入 inflate） */
    let active = 0, peakActive = 0, totalInvoked = 0;
    const zConc = Z.openZip(bigZip, {
      inflateRaw: async (b, maxOut) => {
        totalInvoked++;
        active++;
        if(active > peakActive) peakActive = active;
        await new Promise(r => setTimeout(r, 15));
        try { return await Z.defaultInflateRaw(b, maxOut); }
        finally { active--; }
      }
    });
    const settled = await Promise.allSettled(
      Array.from({ length: 10 }, () => zConc.extract("data/big.bin"))
    );
    const okCount = settled.filter(s => s.status === "fulfilled").length;
    const rejTooLarge = settled.filter(s => s.status === "rejected" && s.reason && s.reason.name === "FspkZipError" && s.reason.code === "E_TOTAL_TOO_LARGE").length;
    eq("并发 10×8MB 最多 7 个成功", okCount, 7);
    eq("并发 10×8MB 其余 3 个报 E_TOTAL_TOO_LARGE", rejTooLarge, 3);
    t("并发峰值进入 inflate 不超 7 个 (≤56MB)，实测 " + peakActive, peakActive <= 7);
    eq("总调用 inflate 次数为 7（超额 3 个提前拒）", totalInvoked, 7);
    eq("并发结束后 extractedBytes = 56MB", zConc.extractedBytes(), 7 * M.LIMITS.FILE_BYTES);

    /* 4c. inflate 失败不泄漏 inFlight 预留额度 */
    let failOnce = true;
    const zRecover = Z.openZip(bigZip, {
      inflateRaw: async (b, maxOut) => {
        if(failOnce){ failOnce = false; throw Z.FspkZipError("E_INFLATE", "模拟单次失败"); }
        return Z.defaultInflateRaw(b, maxOut);
      }
    });
    await expectErr("首轮 inflate 失败抛 E_INFLATE", () => zRecover.extract("data/big.bin"), "E_INFLATE");
    for(let i = 0; i < 7; i++) await zRecover.extract("data/big.bin");
    eq("失败释放预留后仍可完整解压 7×8MB", zRecover.extractedBytes(), 7 * M.LIMITS.FILE_BYTES);
  }

  /* ============ 5. 原型污染防线 / 非字符串边界 / 内部状态隔离 ============ */
  {
    /* 5a. extractAll / readZip 遇到 __proto__ 条目不得污染原型或丢失条目 */
    const protoZip = await Z.writeZip([
      { path: "manifest.json", data: "{}" },
      { path: "__proto__", data: "proto-payload" }
    ]);
    const protoMap = await Z.openZip(protoZip).extractAll();
    t("extractAll 保留 __proto__ 自有键（不静默丢失）",
      Object.prototype.hasOwnProperty.call(protoMap, "__proto__"));
    eq("extractAll Object.keys 含 __proto__",
      Object.keys(protoMap).sort(), ["__proto__", "manifest.json"]);
    t("extractAll 返回无原型字典（不被 Uint8Array 污染原型）",
      Object.getPrototypeOf(protoMap) === null);
    eq("extractAll __proto__ 载荷完整还原",
      new TextDecoder().decode(protoMap["__proto__"]), "proto-payload");
    t("extractAll 未包含的 toString/constructor 为 undefined",
      protoMap["toString"] === undefined && protoMap["constructor"] === undefined);

    const protoRead = await Z.readZip(protoZip);
    t("readZip.files 同样无原型污染且保留 __proto__",
      Object.getPrototypeOf(protoRead.files) === null &&
      Object.prototype.hasOwnProperty.call(protoRead.files, "__proto__"));

    /* 5b. has / extract / writeZip 对 Object.create(null) / Symbol 不抛原始 TypeError */
    const zSafe = Z.openZip(protoZip);
    const nullObj = Object.create(null);
    const sym = Symbol("entry");
    let hasNullOk = false, hasSymOk = false;
    try { hasNullOk = zSafe.has(nullObj) === false; } catch(e) { hasNullOk = false; }
    try { hasSymOk = zSafe.has(sym) === false; } catch(e) { hasSymOk = false; }
    t("has(Object.create(null)) 返回 false 不抛 TypeError", hasNullOk);
    t("has(Symbol) 返回 false 不抛 TypeError", hasSymOk);
    eq("has(null/undefined/123) 均返回 false",
      [zSafe.has(null), zSafe.has(undefined), zSafe.has(123)], [false, false, false]);

    await expectErr("extract(Object.create(null)) 拒 FspkZipError(E_NO_ENTRY)",
      () => zSafe.extract(nullObj), "E_NO_ENTRY");
    await expectErr("extract(Symbol) 拒 FspkZipError(E_NO_ENTRY)",
      () => zSafe.extract(sym), "E_NO_ENTRY");
    await expectErr("writeZip path=Object.create(null) 拒 FspkZipError(E_BAD_NAME)",
      () => Z.writeZip([{ path: "manifest.json", data: "{}" }, { path: nullObj, data: "x" }]), "E_BAD_NAME");
    await expectErr("writeZip path=Symbol 拒 FspkZipError(E_BAD_NAME)",
      () => Z.writeZip([{ path: "manifest.json", data: "{}" }, { path: sym, data: "x" }]), "E_BAD_NAME");

    /* 5c. 外部篡改 z.entries 或其元素对象不得破坏后续 has / extract / extractAll */
    const isoZip = await Z.writeZip([
      { path: "manifest.json", data: "{\"v\":1}" },
      { path: "data/a.txt", data: "hello-iso" }
    ]);
    const zIso = Z.openZip(isoZip);
    zIso.entries[1].usize = 1;
    zIso.entries[1].offset = 99999;
    zIso.entries[1].crc32 = 0;
    zIso.entries[1].name = "hacked";
    zIso.entries.pop();
    t("篡改并 pop z.entries 后 has 仍返回 true", zIso.has("data/a.txt"));
    eq("篡改 z.entries 后 extract 仍还原原文",
      new TextDecoder().decode(await zIso.extract("data/a.txt")), "hello-iso");
    const isoAll = await zIso.extractAll();
    eq("篡改 z.entries 后 extractAll 仍含全部条目",
      Object.keys(isoAll).sort(), ["data/a.txt", "manifest.json"]);
    eq("篡改 z.entries 后 extractAll 内容完整",
      new TextDecoder().decode(isoAll["data/a.txt"]), "hello-iso");
  }

  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("UNCAUGHT", e); process.exit(1); });
