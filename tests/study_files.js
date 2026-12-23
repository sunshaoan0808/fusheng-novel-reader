/* study 引擎加载清单（study.js 拆分 Step 0~5）
 * 所有 study 相关测试按本清单顺序加载，禁止再各自硬编码单文件路径。
 * 顺序：主引擎（Step 5 后为导出 facade：常量+存储核心+薄委托桩+组装面）在前，
 * 拆出的叶子域文件在后（依赖 study.js 暴露的 _internal 桥；
 * course 携内置课数据 LESSON、session 携 MASTERY_LABELS/PLAN_KEY、
 * review 携 P1-r2 常量，均加载即经桥回填 studyExt，顺序不可调换）。 */
"use strict";
const fs = require("fs");
const vm = require("vm");

const STUDY_FILES = ["rp/study.js", "rp/study_course.js", "rp/study_session.js", "rp/study_llm.js", "rp/study_persona.js", "rp/study_settle.js", "rp/study_judge.js", "rp/study_review.js"];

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
