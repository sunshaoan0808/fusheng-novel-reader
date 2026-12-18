/* study 引擎加载清单（study.js 拆分 Step 0）
 * 所有 study 相关测试按本清单顺序加载，禁止再各自硬编码单文件路径。
 * Step 0 清单只有 rp/study.js；后续拆出的 rp/study_*.js 在此登记（旧文件在前，新文件在后）。 */
"use strict";
const fs = require("fs");
const vm = require("vm");

const STUDY_FILES = ["rp/study.js"];

function loadStudyFiles(ctx, WWW, opts){
  opts = opts || {};
  for (const f of STUDY_FILES) {
    let src = fs.readFileSync(WWW + "/" + f, "utf8");
    if (opts.transform) src = opts.transform(f, src);
    vm.runInContext(src, ctx, { filename: f });
  }
}

function readStudyAll(WWW, sep){
  return STUDY_FILES.map(f => fs.readFileSync(WWW + "/" + f, "utf8")).join(sep || "\n");
}

module.exports = { STUDY_FILES, loadStudyFiles, readStudyAll };
