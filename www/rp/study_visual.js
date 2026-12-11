/* 同修 · SVG 图示（纯字符串生成，无 DOM 依赖，可在 Node 里直接测）。
 * 两张图共用主题 CSS 变量；页面 app_study.js 只负责把字符串塞进 #study-visual。
 * 动效：路径描线动画；animate=false（prefers-reduced-motion）时由 sv-still 关闭。 */
var ND_STUDY_SVG = (function(){
"use strict";

function xesc(s){
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/* ---------- 交互作用图：两点一线 + 可加预测 ---------- */
var IX = 96, IY = 258, TOP = 42, BOTTOM = 184;
function py(v){ return Math.round((BOTTOM - (v - 2) / 9 * (BOTTOM - TOP)) * 10) / 10; }

var PTS = [
  { id: "bl_al", x: IX, y: py(10), v: 10, line: "bl", label: "B 低 · A 低：基线 10" },
  { id: "bl_ah", x: IY, y: py(6), v: 6, line: "bl", label: "B 低 · A 高：A 单独效果 10→6（−4）" },
  { id: "bh_al", x: IX, y: py(8), v: 8, line: "bh", label: "B 高 · A 低：B 单独效果 10→8（−2）" },
  { id: "bh_ah", x: IY, y: py(9), v: 9, line: "bh", label: "B 高 · A 高：实际 9；可加预测只有 4，多出 5" }
];
var PRED_Y = py(4);

function pointSVG(p, selected){
  var sel = p.id === selected;
  var lx = p.v === 6 || p.v === 8 ? p.x - 18 : p.x + 10;
  var ly = p.v === 6 || p.v === 8 ? p.y + 5 : p.y - 10;
  return '<g class="sv-pt ' + (sel ? "is-sel " : "") + 'sv-pt-' + p.line + '" role="button" tabindex="0" '
    + 'aria-label="' + xesc(p.label) + '" onclick="studyPickData(\'' + p.id + '\')" '
    + 'onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();studyPickData(\'' + p.id + '\');}">'
    + (sel ? '<circle class="sv-selring" cx="' + p.x + '" cy="' + p.y + '" r="10"></circle>' : "")
    + '<circle class="sv-dot" cx="' + p.x + '" cy="' + p.y + '" r="5"></circle>'
    + '<text class="sv-val" x="' + lx + '" y="' + ly + '">' + p.v + '</text>'
    + '</g>';
}

function interactionSVG(opts){
  opts = opts || {};
  var selected = opts.selected || "";
  var forecast = !!opts.showForecast;
  var animate = opts.animate !== false;
  var p = {};
  PTS.forEach(function(x){ p[x.id] = x; });
  var h = [];
  h.push('<svg class="study-svg' + (animate ? "" : " sv-still") + '" viewBox="0 0 340 232" role="img" aria-label="DOE 交互作用图：A 低到高，B 低与 B 高两条线">');
  h.push('<rect class="sv-bg" x="0" y="0" width="340" height="232" rx="10"></rect>');
  h.push('<text class="sv-note" x="54" y="26">不平行 = 有交互</text>');
  /* 轴 */
  h.push('<line class="sv-axis" x1="54" y1="184" x2="300" y2="184"></line>');
  h.push('<line class="sv-axis" x1="54" y1="42" x2="54" y2="184"></line>');
  h.push('<text class="sv-axlbl" x="96" y="202">A 低</text>');
  h.push('<text class="sv-axlbl" x="258" y="202">A 高</text>');
  h.push('<text class="sv-axlbl" x="42" y="38">结果</text>');
  /* 两条线（各自一个 path，测试按 sv-line 计数） */
  h.push('<path class="sv-line sv-line-bl" d="M' + IX + ' ' + p.bl_al.y + ' L' + IY + ' ' + p.bl_ah.y + '"></path>');
  h.push('<path class="sv-line sv-line-bh" d="M' + IX + ' ' + p.bh_al.y + ' L' + IY + ' ' + p.bh_ah.y + '"></path>');
  h.push('<text class="sv-ser" x="62" y="52">B 低</text>');
  h.push('<text class="sv-ser" x="62" y="99">B 高</text>');
  /* 无交互预测：虚线到 4，再用括号标出与实际 9 的差距 5 */
  if(forecast){
    h.push('<path class="sv-forecast" d="M' + IX + ' ' + p.bh_al.y + ' L' + IY + ' ' + PRED_Y + '"></path>');
    h.push('<circle class="sv-preddot" cx="' + IY + '" cy="' + PRED_Y + '" r="4"></circle>');
    h.push('<text class="sv-pred" x="' + IY + '" y="' + (PRED_Y + 17) + '">预测 4</text>');
    h.push('<path class="sv-bracket" d="M272 ' + PRED_Y + ' L272 ' + p.bh_ah.y + '"></path>');
    h.push('<line class="sv-bracket" x1="267" y1="' + PRED_Y + '" x2="277" y2="' + PRED_Y + '"></line>');
    h.push('<line class="sv-bracket" x1="267" y1="' + p.bh_ah.y + '" x2="277" y2="' + p.bh_ah.y + '"></line>');
    h.push('<text class="sv-gap" x="282" y="' + ((PRED_Y + p.bh_ah.y) / 2 + 5) + '">5</text>');
  }
  PTS.forEach(function(pt){ h.push(pointSVG(pt, selected)); });
  /* 图例 */
  h.push('<line class="sv-leg sv-leg-bl" x1="54" y1="218" x2="78" y2="218"></line>');
  h.push('<text class="sv-legtxt" x="84" y="222">B 低（10→6）</text>');
  h.push('<line class="sv-leg sv-leg-bh" x1="192" y1="218" x2="216" y2="218"></line>');
  h.push('<text class="sv-legtxt" x="222" y="222">B 高（8→9）</text>');
  h.push('</svg>');
  return h.join("");
}

function pointById(id){
  for(var i = 0; i < PTS.length; i++) if(PTS[i].id === id) return PTS[i];
  return null;
}

/* ---------- L9 自由度账本：4 列 × 2 格 = 8 格 ---------- */
function dofSVG(mode){
  var inter = mode === "interaction";
  var cols = [
    { name: "A", lost: false },
    { name: "B", lost: false },
    { name: "C", lost: inter },
    { name: "D", lost: inter }
  ];
  var x0 = 30, cw = 64, cellW = 58, rowY = [70, 112], cellH = 34;
  var h = [];
  h.push('<svg class="study-svg" viewBox="0 0 340 210" role="img" aria-label="L9 自由度账本：8 个自由度格，' + (inter ? "估计 AB 交互占四格" : "四个三水平因素放满") + '">');
  h.push('<rect class="sv-bg" x="0" y="0" width="340" height="210" rx="10"></rect>');
  h.push('<text class="sv-note" x="30" y="20">' + (inter ? "估 AB 交互：牺牲 2 个因素列" : "4 个三水平因素放满：8 格") + '</text>');
  cols.forEach(function(c, i){
    var x = x0 + i * cw;
    h.push('<text class="sv-colhdr' + (c.lost ? " is-lost" : "") + '" x="' + (x + cellW / 2) + '" y="58">'
      + (c.lost ? c.name + " · 牺牲" : c.name + " · 2") + '</text>');
    rowY.forEach(function(y, r){
      h.push('<rect class="sv-cell' + (c.lost ? " is-lost" : "") + '" data-col="' + c.name + '" data-row="' + r
        + '" x="' + x + '" y="' + y + '" width="' + cellW + '" height="' + cellH + '" rx="5"></rect>');
    });
  });
  if(inter){
    /* AB 占两列（4 格），用括号标出来 */
    h.push('<path class="sv-dof-bracket" d="M158 46 L158 38 L280 38 L280 46"></path>');
    h.push('<text class="sv-dof-bracket-t" x="219" y="32">AB = 4 df（2 列）</text>');
    h.push('<text class="sv-lost" x="158" y="166">C 列变灰</text>');
    h.push('<text class="sv-lost" x="222" y="166">D 列变灰</text>');
    h.push('<text class="sv-dofnote" x="30" y="196">A(2) + B(2) + AB(4 = 2 列) = 8；C、D 两列让给交互，不再估主效应。</text>');
  } else {
    h.push('<text class="sv-dofnote" x="30" y="196">A、B、C、D 各占 2 个自由度（每列 2 格），8 格刚好放满。</text>');
  }
  h.push('</svg>');
  return h.join("");
}

/* ---------- 通用知识点地图：导入课用；节点按状态着色，连线表顺序 ---------- */
var MAP_LABELS = {
  "new": "未学", "asking": "提问中", "stuck": "卡住",
  "hinted": "已提示", "derived": "已推导", "review": "待复习"
};
function mapState(s, kp, now){
  if(!s) return "new";
  var due = (s.reviews || []).some(function(r){ return r.kpId === kp.id && r.status === "pending" && r.due <= now; });
  if(due) return "review";
  var x = s.kps && s.kps[kp.id];
  return (x && x.state) || "new";
}
function shortTitle(t, n){
  var s = String(t == null ? "" : t);
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}
function mapSVG(opts){
  opts = opts || {};
  var lesson = opts.lesson || { kps: [] };
  var s = opts.session || null;
  var now = opts.now || Date.now();
  var animate = opts.animate !== false;
  var kps = Array.isArray(lesson.kps) ? lesson.kps : [];
  var rowH = 54, top = 38;
  var height = Math.max(120, top + Math.max(1, kps.length) * rowH + 12);
  var h = [];
  h.push('<svg class="study-svg sv-map' + (animate ? "" : " sv-still") + '" viewBox="0 0 340 ' + height + '" role="img" aria-label="知识点地图：共 ' + kps.length + ' 个知识点，按顺序推进">');
  h.push('<rect class="sv-bg" x="0" y="0" width="340" height="' + height + '" rx="10"></rect>');
  h.push('<text class="sv-note" x="30" y="21">知识点地图 · 按顺序推进</text>');
  kps.forEach(function(kp, i){
    var y = top + i * rowH;
    var state = mapState(s, kp, now);
    /* 防御：即使调用方传了未归一化的 session，也只允许白名单状态进 class/data-*。 */
    if(!Object.prototype.hasOwnProperty.call(MAP_LABELS, state)) state = "new";
    var cur = !!(s && !s.completedAt && i === (parseInt(s.kpIndex, 10) || 0));
    if(i < kps.length - 1){
      h.push('<path class="sv-map-edge" d="M170 ' + (y + 40) + ' L170 ' + (y + rowH - 6) + '"></path>');
      h.push('<polygon class="sv-map-arrow" points="166,' + (y + rowH - 10) + ' 174,' + (y + rowH - 10) + ' 170,' + (y + rowH - 3) + '"></polygon>');
    }
    h.push('<g class="sv-map-node sv-map-' + state + (cur ? ' is-cur' : '') + '" data-state="' + state + '"'
      + ' aria-label="第 ' + (i + 1) + ' 个知识点：' + xesc(kp.title || "") + '，' + xesc(MAP_LABELS[state] || state) + '">');
    h.push('<rect class="sv-map-box" x="30" y="' + y + '" width="280" height="40" rx="10"></rect>');
    if(cur) h.push('<rect class="sv-map-ring" x="28" y="' + (y - 2) + '" width="284" height="44" rx="12"></rect>');
    h.push('<circle class="sv-map-dot" cx="50" cy="' + (y + 20) + '" r="11"></circle>');
    h.push('<text class="sv-map-idx" x="50" y="' + (y + 24) + '">' + (i + 1) + '</text>');
    h.push('<text class="sv-map-title" x="70" y="' + (y + 17) + '">' + xesc(shortTitle(kp.title || ("知识点 " + (i + 1)), 18)) + '</text>');
    h.push('<text class="sv-map-state" x="298" y="' + (y + 17) + '">' + xesc(MAP_LABELS[state] || state) + '</text>');
    h.push('</g>');
  });
  h.push('</svg>');
  return h.join("");
}

return {
  interactionSVG: interactionSVG,
  dofSVG: dofSVG,
  mapSVG: mapSVG,
  pointById: pointById,
  PTS: PTS,
  _xesc: xesc
};
})();

if(typeof module !== "undefined" && module.exports) module.exports = ND_STUDY_SVG;
if(typeof window !== "undefined") window.ND_STUDY_SVG = ND_STUDY_SVG;
