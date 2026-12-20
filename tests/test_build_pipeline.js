/* 打包管线回归（P0 构建双源）:
 * 1) android/build.sh 支持构建树种子注入并按构建树源码重建 startup.js，不再冻结 null；
 *    仓库 www/rp/img_seed.js 仍必须是 null 占位（不把 key 带进仓库）。
 * 2) 构建预检不再生成运行时不用/会破坏拆包的完整 data.js；data.js(瘦身) 与
 *    data/index.json、data/run_<id>.js 必须一致，否则 build.sh 非零退出。
 * 用 PREFLIGHT_ONLY=1 + 假种子在临时构建树验证，不真打包、不读真种子。
 */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const cp = require("child_process");

const REPO = path.resolve(__dirname, "..");
const WWW = fs.existsSync(path.join(REPO, "assets/www")) ? path.join(REPO, "assets/www") : path.join(REPO, "www");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function copyFile(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

/* 最小构建树：只复制 preflight/bundle 需要的文件，避免复制整份 59MB 资产。
 * 注意不能硬链可变文件（写入会污染仓库）。 */
function makeBuildTree() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "p0build-"));
  const app = path.join(tmp, "app");
  const www = path.join(app, "assets", "www");
  fs.mkdirSync(www, { recursive: true });
  for (const f of ["index.html", "build-startup.cjs", "data.js", "startup.js"]) copyFile(path.join(WWW, f), path.join(www, f));
  const html = fs.readFileSync(path.join(WWW, "index.html"), "utf8");
  const manifest = /<!-- STARTUP-SOURCES\n([\s\S]*?)\nEND-STARTUP-SOURCES -->/.exec(html);
  const sources = [...manifest[1].matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
  for (const f of sources) copyFile(path.join(WWW, f), path.join(www, f));
  copyFile(path.join(WWW, "data", "index.json"), path.join(www, "data", "index.json"));
  const idx = JSON.parse(fs.readFileSync(path.join(WWW, "data", "index.json"), "utf8"));
  for (const r of idx) {
    const rf = "run_" + r.run_id + ".js";
    copyFile(path.join(WWW, "data", rf), path.join(www, "data", rf));
  }
  return { tmp, app, www };
}

function runPreflight(app, extraEnv) {
  const env = Object.assign({}, process.env, { APP: app, PREFLIGHT_ONLY: "1" });
  delete env.IMG_SEED_JSON;
  delete env.IMG_SEED_FILE;
  delete env.REQUIRE_IMG_SEED;
  Object.assign(env, extraEnv || {});
  return cp.spawnSync("bash", [path.join(REPO, "android", "build.sh")], {
    cwd: REPO, env, encoding: "utf8", maxBuffer: 32 << 20
  });
}

function loadSeed(file) {
  const sb = {};
  sb.window = sb;
  vm.runInNewContext(fs.readFileSync(file, "utf8"), sb, { filename: "img_seed.js" });
  return sb.__IMG_SEED__;
}

const FAKE = { name: "测试种子", base: "https://fake.example/v1", key: "FAKEKEY", model: "fake-image" };
const FAKE2 = { name: "已有种子", base: "https://fake2.example/v1", key: "FAKEKEY2", model: "fake-image-2" };

/* 仓库占位: 恒为 null，绝不提交种子 */
{
  const repoSeed = fs.readFileSync(path.join(WWW, "rp", "img_seed.js"), "utf8");
  t("仓库 rp/img_seed.js 保持 null 占位", /window\.__IMG_SEED__\s*=\s*null\s*;/.test(repoSeed));
  const repoStartup = fs.readFileSync(path.join(WWW, "startup.js"), "utf8");
  t("仓库 startup.js 内嵌占位 null", repoStartup.includes("window.__IMG_SEED__ = null;"));
}

/* 1) IMG_SEED_JSON 注入 → 构建树 startup.js 真正包含非 null 种子 */
{
  const bt = makeBuildTree();
  const dataBefore = fs.readFileSync(path.join(bt.www, "data.js"), "utf8");
  const r = runPreflight(bt.app, { IMG_SEED_JSON: JSON.stringify(FAKE) });
  t("假种子注入 preflight 成功", r.status === 0);
  const seed = loadSeed(path.join(bt.www, "rp", "img_seed.js"));
  t("构建树 rp/img_seed.js 为假种子", seed && seed.key === FAKE.key && seed.base === FAKE.base && seed.model === FAKE.model);
  const bundle = fs.readFileSync(path.join(bt.www, "startup.js"), "utf8");
  t("构建树 startup.js 不再是 null 占位", !bundle.includes("window.__IMG_SEED__ = null;"));
  t("构建树 startup.js 内嵌假种子", bundle.includes('"key":"FAKEKEY"') && bundle.includes('"base":"https://fake.example/v1"'));
  /* 仓库未被污染 */
  const repoAfter = fs.readFileSync(path.join(WWW, "rp", "img_seed.js"), "utf8");
  t("仓库 rp/img_seed.js 未被注入污染", /window\.__IMG_SEED__\s*=\s*null\s*;/.test(repoAfter));
  /* 数据单源: data.js 未被重写成完整版，保持瘦身且字节不变 */
  t("build.sh 不再重写/破坏 data.js（保持瘦身字节一致）",
    fs.readFileSync(path.join(bt.www, "data.js"), "utf8") === dataBefore);
  t("startup.js 内嵌的是瘦身 data.js（runs/rp_cards 空壳）",
    bundle.includes('window.__DATA__={"index":') && bundle.includes(',"runs":{},"rp_cards":{}};'));
  fs.rmSync(bt.tmp, { recursive: true, force: true });
}

/* 2) IMG_SEED_FILE 支持 JSON 文件；无 env 时保留构建树已有种子并重建 bundle */
{
  const bt = makeBuildTree();
  const seedFile = path.join(bt.tmp, "seed.json");
  fs.writeFileSync(seedFile, JSON.stringify(FAKE), "utf8");
  const r = runPreflight(bt.app, { IMG_SEED_FILE: seedFile });
  t("IMG_SEED_FILE 注入成功", r.status === 0 && loadSeed(path.join(bt.www, "rp", "img_seed.js")).key === FAKE.key);
  fs.rmSync(bt.tmp, { recursive: true, force: true });
}
{
  const bt = makeBuildTree();
  /* 先放一个已有非 null 种子（模拟历史本地构建树），且 startup.js 仍是旧 null 版 */
  fs.writeFileSync(path.join(bt.www, "rp", "img_seed.js"),
    "window.__IMG_SEED__ = " + JSON.stringify(FAKE2) + ";\n", "utf8");
  const r = runPreflight(bt.app, {});
  t("无 env 保留构建树已有种子而不报错", r.status === 0);
  const bundle = fs.readFileSync(path.join(bt.www, "startup.js"), "utf8");
  t("已有构建树种子被重建进 startup.js", bundle.includes('"key":"FAKEKEY2"') && !bundle.includes("window.__IMG_SEED__ = null;"));
  fs.rmSync(bt.tmp, { recursive: true, force: true });
}

/* 3) REQUIRE_IMG_SEED=1 下无种子必须 FATAL，防止发布包静默空种子 */
{
  const bt = makeBuildTree();
  const r = runPreflight(bt.app, { REQUIRE_IMG_SEED: "1" });
  t("REQUIRE_IMG_SEED=1 无种子构建失败", r.status !== 0);
  t("空种子失败信息明确", /FATAL: REQUIRE_IMG_SEED=1/.test((r.stdout || "") + (r.stderr || "")));
  fs.rmSync(bt.tmp, { recursive: true, force: true });
}

/* 4) 数据单源门禁: index.json 与瘦身 data.js 不一致 / 缺 run 文件必须失败 */
{
  const bt = makeBuildTree();
  const p = path.join(bt.www, "data", "index.json");
  const idx = JSON.parse(fs.readFileSync(p, "utf8"));
  idx[0].novel = idx[0].novel + "（篡改）";
  fs.writeFileSync(p, JSON.stringify(idx), "utf8");
  const r = runPreflight(bt.app, {});
  t("index.json 与 data.js 漂移时 preflight 失败", r.status !== 0);
  t("漂移报错指向 split_data/build-startup", /split_data/.test((r.stdout || "") + (r.stderr || "")));
  fs.rmSync(bt.tmp, { recursive: true, force: true });
}
{
  const bt = makeBuildTree();
  const p = path.join(bt.www, "data", "index.json");
  const idx = JSON.parse(fs.readFileSync(p, "utf8"));
  fs.unlinkSync(path.join(bt.www, "data", "run_" + idx[0].run_id + ".js"));
  const r = runPreflight(bt.app, {});
  t("缺失按需 run 文件时 preflight 失败", r.status !== 0);
  t("缺 run 报错列出缺失文件", /data\/run_.*\.js/.test((r.stdout || "") + (r.stderr || "")));
  fs.rmSync(bt.tmp, { recursive: true, force: true });
}

console.log(`test_build_pipeline: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
