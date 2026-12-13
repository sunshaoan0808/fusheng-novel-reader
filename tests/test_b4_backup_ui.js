/* B4 备份与恢复 UI (2026-12-13)
 * 验收：两个敏感勾选默认关（includes=false）+ 勾选后 includes=true 且真的进包（soulmem/soul 记忆）；
 *       B1+B2 真跑小种子出包（manifest 字段齐全、体积预估>0）；健康时间格式；
 *       从文件恢复只校验不写盘（零写入 + 篡改拒绝）；无桥时 runBackup 明确失败并记健康。
 * 零依赖：Node 24 直接 require B1/B2/B4（B4 的 DOM 部分不参与本测试）。 */
"use strict";
const path = require("path");
const fs = require("fs");
const ROOT = process.cwd();
const WWW = fs.existsSync(path.join(ROOT, "assets/www")) ? "assets/www" : "www";
const B1 = require(path.join(ROOT, WWW, "rp/backup.js"));
const B2 = require(path.join(ROOT, WWW, "rp/backup_pkg.js"));
global.RP_BACKUP = B1;
global.RP_BACKUP_PKG = B2;
const UI = require(path.join(ROOT, WWW, "rp/backup_ui.js"));
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const J = v => JSON.stringify(v);

/* ---------- 小种子：聊天 / 接口配置(含 Key) / 角色卡(私有记忆) / Soul 备份 ---------- */
const card = {
  id: "c1", name: "测试角色",
  extensions: { soul: { memory: { long_term: { facts: [{ text: "私有记忆-不应默认导出" }] } }, relations: { r1: { aff: 9 } } }, soul_md: "人设" }
};
const SEED = {
  "nd_chat_hlm_a": J([{ role: "user", content: "你好" }, { role: "assistant", content: "你好呀" }]),
  "nd_api_cfg_v1": J({ base: "https://example.com/v1", key: "sk-SECRET-123", model: "m1" }),
  "nd_custom_chars": J([card]),
  "nd_soulmem_bak_1": J({ text: "Soul 备份原文" }),
  "nd_theme_v1": "dark"
};
function mkStorage(seed){
  const m = new Map(Object.entries(seed || {}));
  const writes = [];
  return {
    _m: m, _writes: writes,
    get length() { return m.size; },
    key: i => Array.from(m.keys())[i] ?? null,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { writes.push(k); m.set(k, String(v)); },
    removeItem: k => m.delete(k)
  };
}
const st = mkStorage(SEED);
const pack = (includes) => UI.collectAndPack({ includes, storage: st });

(async () => {
  /* ---------- A. buildBackupOptions：默认最小集 ---------- */
  const d0 = UI.buildBackupOptions();
  t("A1 无参默认 apiKeys=false", d0.apiKeys === false);
  t("A1 无参默认 privateMemory=false", d0.privateMemory === false);
  t("A1 无参默认 uploads=false", d0.uploads === false);
  const d1 = UI.buildBackupOptions({});
  t("A2 空对象默认关", d1.apiKeys === false && d1.privateMemory === false);
  const d2 = UI.buildBackupOptions({ apiKeys: true });
  t("A3 只勾 Key：apiKeys=true / privateMemory=false", d2.apiKeys === true && d2.privateMemory === false);
  const d3 = UI.buildBackupOptions({ apiKeys: true, privateMemory: true });
  t("A4 都勾：两项 true", d3.apiKeys === true && d3.privateMemory === true);
  const d4 = UI.buildBackupOptions({ apiKeys: { checked: true }, privateMemory: { checked: false } });
  t("A5 直接传 checkbox 元素（按 .checked 取）", d4.apiKeys === true && d4.privateMemory === false);
  const d5 = UI.buildBackupOptions({ apiKeys: 1, privateMemory: "true" });
  t("A6 非 true 的脏值不放行（仍是关）", d5.apiKeys === false && d5.privateMemory === false);

  /* ---------- B. 真跑 B1+B2：默认包不含 Key / 私有记忆 ---------- */
  const r0 = await pack(d0);
  const m0 = r0.manifest;
  t("B1 打包出非空 zip 字节", r0.bytes instanceof Uint8Array && r0.bytes.length > 0);
  t("B1 包内条目 >0", Array.isArray(m0.entries) && m0.entries.length > 0);
  t("B1 manifest 字段齐全（app/kind/schema/createdAt/counts/bytes/includes/entries/manifestDigest）",
    m0.app === "fusheng" && m0.kind === "backup" && m0.schema === 1 &&
    typeof m0.createdAt === "string" && m0.createdAt.length > 0 &&
    !!m0.counts && !!m0.bytes && !!m0.includes && Array.isArray(m0.entries) && typeof m0.manifestDigest === "string");
  t("B2 默认 manifest.includes.apiKeys=false", m0.includes.apiKeys === false);
  t("B2 默认 manifest.includes.privateMemory=false", m0.includes.privateMemory === false);
  const cfgText0 = r0.serialized.files.find(f => f.path === "data/config.json").text;
  t("B3 默认包里 Key 被置空并标 __redacted", cfgText0.indexOf("sk-SECRET-123") < 0 && /__redacted/.test(cfgText0));
  const cardsText0 = r0.serialized.files.find(f => f.path === "data/cards.json").text;
  t("B4 默认包里角色卡私有记忆被剥离", cardsText0.indexOf("私有记忆-不应默认导出") < 0 && cardsText0.indexOf("\"soul\"") < 0);
  t("B5 默认包不含 soulmem 备份域", !m0.counts.soulbak);

  /* ---------- C. 勾选后 includes=true 且真进包 ---------- */
  const r1 = await pack(UI.buildBackupOptions({ apiKeys: true, privateMemory: true }));
  const m1 = r1.manifest;
  t("C1 勾选后 manifest.includes.apiKeys=true", m1.includes.apiKeys === true);
  t("C2 勾选后 manifest.includes.privateMemory=true", m1.includes.privateMemory === true);
  t("C3 勾选后 soulmem 备份域进包", m1.counts.soulbak === 1);
  const cfgText1 = r1.serialized.files.find(f => f.path === "data/config.json").text;
  t("C4 勾选后 Key 原值进包", cfgText1.indexOf("sk-SECRET-123") >= 0 && !/__redacted/.test(cfgText1));
  const cardsText1 = r1.serialized.files.find(f => f.path === "data/cards.json").text;
  t("C5 勾选后私有记忆进包", cardsText1.indexOf("私有记忆-不应默认导出") >= 0);

  /* ---------- D. 体积预估 ---------- */
  const est1 = UI.estimateSize(r0.collected);
  t("D1 采集后体积预估 >0", est1.bytes > 0);
  t("D2 体积预估带可读文案", /^\d+(\.\d+)?\s?(B|KB|MB|GB)$/.test(est1.text));
  t("D3 分域体积之和等于总量", Object.keys(est1.byDomain).reduce((a, k) => a + est1.byDomain[k], 0) === est1.bytes);
  t("D4 勾选私有记忆后预估 >= 默认", UI.estimateSize(r1.collected).bytes >= est1.bytes);
  const est0 = UI.estimateSize({ domains: {} });
  t("D5 空采集预估=0 且文案 0 B", est0.bytes === 0 && est0.text === "0 B");

  /* ---------- E. 健康时间格式 ---------- */
  t("E1 无记录显示「从未备份成功」", UI.formatHealth({}) === "从未备份成功" && UI.formatHealth(null) === "从未备份成功");
  const okAt = new Date(2026, 11, 13, 9, 5).getTime();
  const h1 = UI.formatHealth({ lastOkAt: okAt, lastOkBytes: 2048, lastOkName: "fusheng-backup-20261213-0905.zip", ok: true });
  t("E2 成功时间格式 YYYY-MM-DD HH:mm", /^上次成功：2026-12-13 09:05/.test(h1));
  t("E3 健康行带体积与文件名", h1.indexOf("2 KB") >= 0 && h1.indexOf(".zip") >= 0);
  const h2 = UI.formatHealth({ lastOkAt: okAt, lastAttemptAt: okAt + 60000, ok: false, error: "no-bridge" });
  t("E4 最近失败追加提示", /最近一次失败：2026-12-13 09:06/.test(h2) && h2.indexOf("no-bridge") >= 0);
  const h3 = UI.formatHealth({ lastOkAt: okAt, lastAttemptAt: okAt - 1000, ok: false });
  t("E5 旧的失败不覆盖新的成功提示", h3.indexOf("最近一次失败") < 0);
  t("E6 非法时间不崩", typeof UI.formatHealth({ lastOkAt: "abc" }) === "string");

  /* ---------- F. 从文件恢复：只校验、零写入 ---------- */
  const inspectOK = await UI.inspectFile({ bytes: r0.bytes, name: "x.zip", storage: st });
  t("F1 合法包校验通过并回 manifest 摘要", inspectOK.ok === true && inspectOK.manifest.app === "fusheng");
  t("F2 摘要含 includes 明示（Key/私有记忆）", inspectOK.includes.apiKeys === false && inspectOK.includes.privateMemory === false);
  t("F3 校验阶段零存储写入", st._writes.length === 0);
  /* 翻转 manifest 正文里的一个字节（用文件名定位，避开头部字段） */
  const tampered = Uint8Array.from(r0.bytes);
  const at = Buffer.from(tampered).indexOf(Buffer.from("manifest.json", "utf8"));
  tampered[at + 40] ^= 0xff;
  let tamperErr = "";
  try { await UI.inspectFile({ bytes: tampered }); } catch (e) { tamperErr = (e && e.code) || "err"; }
  t("F4 篡改包被拒（且仍未写盘）", tamperErr !== "" && st._writes.length === 0);
  const lines = UI.formatManifest(m0);
  t("F5 manifest 摘要多行且含「包含 API Key」", Array.isArray(lines) && lines.length >= 4 && lines.join("\n").indexOf("包含 API Key") >= 0);
  t("F6 manifest 缺点时不崩", UI.formatManifest(null).length === 1);

  /* ---------- G. 无桥时 runBackup 明确失败并记健康 ---------- */
  let noBridge = "";
  try { await UI.runBackup({ storage: st }); } catch (e) { noBridge = (e && e.code) || ""; }
  t("G1 无桥 runBackup 报 no-bridge", noBridge === "no-bridge");
  const hAfterFail = UI.readHealth({ storage: st });
  t("G2 失败也落健康（ok=false 带 error）", hAfterFail.ok === false && !!hAfterFail.error && !hAfterFail.lastOkAt);

  /* ---------- H. 假桥成功路径：写盘 + 更新「上次成功时间」 ---------- */
  const writes = [];
  global.RP_BACKUP_BRIDGE = {
    hasBridge: () => true,
    hasSAF: () => false,
    write: (name, bytes) => { writes.push([name, bytes.length]); return Promise.resolve({ ok: true, name, size: bytes.length }); }
  };
  const st2 = mkStorage(SEED);
  const rb = await UI.runBackup({ storage: st2 });
  t("H1 真写盘且文件名合法", writes.length === 1 && /^fusheng-backup-\d{8}-\d{4}\.zip$/.test(writes[0][0]));
  t("H2 写入字节数与包一致", writes[0][1] === rb.bytesLen && rb.bytesLen > 0);
  const hOK = UI.readHealth({ storage: st2 });
  t("H3 成功后健康记录 lastOkAt/lastOkBytes", hOK.ok === true && hOK.lastOkAt > 0 && hOK.lastOkBytes === rb.bytesLen);
  t("H4 formatHealth 能读懂刚落盘的记录", /^上次成功：\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(UI.formatHealth(hOK)));

  /* ---------- I. 设置页入口 / 文件名 / 配置 ---------- */
  const html = UI.backupUiCardHTML();
  t("I1 入口卡片含 setcard 与打开按钮", html.indexOf("bku_setcard") >= 0 && html.indexOf("backupUiOpen()") >= 0);
  t("I2 入口卡片零插值（无模板变量、无健康内容）", html.indexOf("${") < 0 && html.indexOf("上次成功") < 0);
  t("I3 文件名白名单字符集", /^[A-Za-z0-9._-]+$/.test(UI.backupName(okAt)) && UI.backupName(okAt).indexOf("..") < 0);
  const st3 = mkStorage({});
  t("I4 自动备份默认关", UI.readCfg({ storage: st3 }).auto === false);
  UI.saveCfg({ auto: true }, { storage: st3 });
  t("I5 自动备份开关落 nd_backup_cfg", UI.readCfg({ storage: st3 }).auto === true && st3.getItem("nd_backup_cfg").indexOf("\"auto\":true") >= 0);

  console.log(`b4_backup_ui: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("CRASH:", e && e.stack || e); process.exit(1); });
