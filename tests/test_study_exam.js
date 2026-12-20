/* RP_STUDY_EXAM 回归：结业卷生成、数值/关键词判分、未及格/及格、记录与结业章。 */
"use strict";
const path = require("path");
let pass = 0, fail = 0;
const t = (n, ok, d) => { if(ok) pass++; else { fail++; console.log("FAIL:", n, d ? " :: " + d : ""); } };
globalThis.localStorage = (()=>{ let m={}; return {getItem:k=>m[k]??null,setItem:(k,v)=>{m[k]=String(v)},removeItem:k=>delete m[k],clear:()=>{m={}}}; })();
const E = require(path.join(__dirname, "..", "www", "rp", "study_exam.js"));
localStorage.clear();
const lesson = { id:"t1", title:"测试课", kps:[
  { id:"kp1", title:"主效应 vs 交互", steps:[
    { question:"变化量？", expect:{type:"number",values:[-4],tolerance:0.1}, explain:"后减前", verify:{question:"复述变化量",expect:{type:"number",values:[-4],tolerance:0.1}} },
    { question:"什么叫交互？", expect:{type:"keywords",any:["依赖","取决于"]}, explain:"随条件变化" }
  ]},
  { id:"kp2", title:"2×2 表读交互", steps:[ { question:"预测值？", expect:{type:"number",values:[4],tolerance:0.1} } ] }
]};
const exam = E.buildExam(lesson);
t("生成结业卷", exam.lessonId === "t1" && exam.questions.length === 3);
t("优先取 verify 题", exam.questions[0].prompt === "复述变化量");
const r1 = E.grade(exam, ["-4", "取决于条件", "3"]);
t("判分 2/3", r1.score === 2 && r1.total === 3 && r1.percent === 67);
t("达到 60% 及格", r1.passed === true);
t("错题有解析", r1.details[2].ok === false && !!r1.details[2].note);
const r2 = E.grade(exam, ["4", "无关", "4"]);
t("数值错 + 否定词判错", r2.score === 1 && r2.passed === false);
t("记录最好成绩", (()=>{ const s1=E.recordAttempt(exam,r2); const s2=E.recordAttempt(exam,r1); return s1.attempts===1 && s2.attempts===2 && s2.best===67 && s2.passed===true; })());
t("结业章", E.medalFor("t1") === true && E.medalFor("nope") === false);
t("统计读取", E.getStats("t1").best === 67 && E.getStats("t1").attempts === 2);
t("空答案 0 分", E.grade(exam, []).score === 0);
t("坏输入不抛", (()=>{ try{ E.buildExam(null); E.grade(null, null); return true; }catch(e){ return false; } })());
console.log(`study_exam: ${pass} pass, ${fail} fail`);
if(fail) process.exit(1);
