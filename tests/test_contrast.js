/* 2026-11-23 对比度与文字阴影回归:
 * (1) 8 套主题全部文字令牌 vs 四个背景令牌 WCAG 对比度 >= 4.5(用户实报"有的看不清"后立的守卫);
 * (2) RP_TSHADOW 三档模块行为(切片求值): 默认 soft、apply 写 data-tshadow、持久化;
 * (3) 设置页接线 + CSS 覆盖层 + immstrip/wirechip 两处定点修复在位。 */
const fs = require("fs"), vm = require("vm"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const themeSrc = fs.readFileSync(path.join(WWW, "rp/theme.js"), "utf8");
const css = fs.readFileSync(path.join(WWW, "style.css"), "utf8");
const ui42 = fs.readFileSync(path.join(WWW, "ui42.css"), "utf8");
const prefs = fs.readFileSync(path.join(WWW, "js/app_prefs.js"), "utf8");
const appjs = fs.readFileSync(path.join(WWW, "app.js"), "utf8");

/* (1) 对比度全量守卫 */
function lum(hex){
  const n = parseInt(hex.slice(1), 16);
  const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(n >> 16 & 255) + 0.7152 * f(n >> 8 & 255) + 0.0722 * f(n & 255);
}
function ratio(a, b){ const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); }
{
  const TEXT = ["--ink", "--ink-dim", "--ink-faint", "--gold", "--gold-soft", "--gold-deep", "--red", "--green", "--warn"];
  const BGS = ["--bg", "--bg2", "--card", "--card2"];
  const re = /\{id:"(\w+)", name:"[^"]+",(?: light:true,)? wp:\{[^}]*\}, desc:"[^"]*",\s*vars:\{(.*?)\}\}/gs;
  let m, themes = 0, worst = 99, worstDesc = "";
  while((m = re.exec(themeSrc))){
    themes++;
    const vars = {};
    for(const vm2 of m[2].matchAll(/"(--[\w-]+)":"(#[0-9a-fA-F]{6})"/g)) vars[vm2[1]] = vm2[2];
    for(const tk of TEXT) for(const bg of BGS){
      const r = ratio(vars[tk], vars[bg]);
      if(r < worst){ worst = r; worstDesc = `${m[1]} ${tk} on ${bg}`; }
    }
  }
  t("解析到 8 套主题", themes === 8);
  t(`全部文字令牌对比度 >= 4.5 (最差 ${worst.toFixed(2)} @ ${worstDesc})`, worst >= 4.5);
}

/* (1b) 金底字令牌 --on-gold（2026-11-28 真浏览器审计补）：浅色主题的 --gold 是
 * 深色点缀而非亮填充，写死 #1c1407 的金底按钮/芯片在浅主题只有约 3.3。
 * on-gold 必须对 gold/gold-soft/gold-deep 三种填充都 >= 4.5。 */
{
  const re = /\{id:"(\w+)", name:"[^"]+",(?: light:true,)? wp:\{[^}]*\}, desc:"[^"]*",\s*vars:\{(.*?)\}\}/gs;
  let m, n = 0, worst = 99, worstDesc = "";
  while((m = re.exec(themeSrc))){
    const vars = {};
    for(const vm2 of m[2].matchAll(/"(--[\w-]+)":"(#[0-9a-fA-F]{6})"/g)) vars[vm2[1]] = vm2[2];
    if(!vars["--on-gold"]) continue;
    n++;
    for(const fill of ["--gold", "--gold-soft", "--gold-deep"]){
      const r = ratio(vars["--on-gold"], vars[fill]);
      if(r < worst){ worst = r; worstDesc = `${m[1]} on-gold on ${fill}`; }
    }
  }
  t("8 套主题都有 --on-gold", n === 8);
  t(`on-gold 对三种金填充 >= 4.5 (最差 ${worst.toFixed(2)} @ ${worstDesc})`, worst >= 4.5);
  t("theme apply 落 data-light", themeSrc.indexOf('setAttribute("data-light"') >= 0);
  t("金底规则走 var(--on-gold)", css.indexOf(".scenchip.on{background:var(--gold); border-color:var(--gold); color:var(--on-gold)") >= 0
    && css.indexOf(".povchip.on{background:var(--gold); border-color:var(--gold); color:var(--on-gold)") >= 0
    && ui42.indexOf(".resume-go{ background:var(--gold); color:var(--on-gold)") >= 0);
  t("tagchip/kindchip/pinedu 不再硬编码深底", css.indexOf("background:#241d12") < 0 && css.indexOf("background:var(--card2);border:1px solid var(--line);border-radius:var(--r-badge)") >= 0);
  t("povchip 未选中态用 --ink", /\.povchip\{[^}]*color:var\(--ink\);/.test(css));
  t("浅色用户气泡与细条覆盖在位", ui42.indexOf('html[data-light="1"] .msg.me .bubble') >= 0 && ui42.indexOf('html[data-light="1"] body.chatmode.immersive .immstrip{') >= 0);
}

/* (1c) 浅色 diff/告警小字对比度（P2-A2）：文本色 × 自身 8% 叠色（再落到 --fill-sunken
 * 的卡片底）后必须 >= 4.5。锁的是**合成后的实际比值**，改令牌或改叠色 alpha 都会变红。 */
{
  const pick = (src, re) => { const m = src.match(re); return m ? m[1] : ""; };
  const lightBlock = pick(css, /html\[data-light="1"\]\{([\s\S]*?)\n\}/);
  const L = {};
  for(const v of lightBlock.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) L[v[1]] = v[2].trim();
  const zh = pick(themeSrc, /\{id:"xuanzhi",[\s\S]*?vars:\{([\s\S]*?)\}\}/);
  const X = {};
  for(const v of zh.matchAll(/"(--[\w-]+)":"(#[0-9a-fA-F]{6})"/g)) X[v[1]] = v[2];
  const rgb = h => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const hex = a => "#" + a.map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
  const rgba = s => { const m = /rgba?\(([^)]+)\)/.exec(s || ""); if(!m) return null;
    const p = m[1].split(",").map(Number); return { rgb: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 }; };
  const over = (c, bg) => hex(c.rgb.map((v, i) => v * c.a + rgb(bg)[i] * (1 - c.a)));
  const BGS = [X["--bg"], X["--bg2"], X["--card"], X["--card2"]].filter(Boolean);
  t("解析到浅色覆盖块与宣纸四底", !!lightBlock && BGS.length === 4);
  const sunken = rgba("rgba(60,45,20,.06)"); /* --fill-sunken: 标签实际落座的卡片底 */
  const worstOf = (fg, tint) => {
    let worst = 99, at = "";
    for(const b of BGS){
      const plate = over(sunken, b);
      const bg = tint ? over(tint, plate) : plate;
      for(const cmp of [ratio(fg, bg), ratio(fg, b)]) if(cmp < worst){ worst = cmp; at = b; }
    }
    return { worst, at };
  };
  for(const [label, fgTok, bgTok] of [["diff-add", "--diff-add", "--diff-add-bg"], ["diff-del", "--diff-del", "--diff-del-bg"]]){
    const r = worstOf(L[fgTok], rgba(L[bgTok]));
    t(`浅色 ${label} 叠色后 >= 4.5 (最差 ${r.worst.toFixed(2)} @ ${r.at})`, r.worst >= 4.5);
  }
  for(const [label, tok] of [["danger-soft", "--danger-soft"], ["hot", "--hot"]]){
    const r = worstOf(L[tok], null);
    t(`浅色 ${label} 四底 >= 4.5 (最差 ${r.worst.toFixed(2)} @ ${r.at})`, r.worst >= 4.5);
  }
  t("diff 标签字号 >= 11px", /\.wd-tag\{\s*font-size:calc\(11px/.test(fs.readFileSync(path.join(WWW, "world.css"), "utf8")));
}

/* (2) RP_TSHADOW 行为(切片求值, 只依赖 localStorage/document) */
{
  const start = themeSrc.indexOf("var RP_TSHADOW = (function(){");
  const end = themeSrc.indexOf("})();", start) + 5;
  t("RP_TSHADOW 模块存在", start >= 0 && end > start);
  const store = {};
  const attrs = {};
  const ctx = { console,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    document: { documentElement: { setAttribute: (k, v) => { attrs[k] = v; } } } };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(themeSrc.slice(start, end), ctx);
  const TS = vm.runInContext("RP_TSHADOW", ctx);
  t("默认 soft 且已写 data-tshadow", TS.get() === "soft" && attrs["data-tshadow"] === "soft");
  t("三档齐全", TS.LEVELS.map(l => l.id).join(",") === "off,soft,strong");
  TS.apply("off", true);
  t("切关: 属性与持久化同步", attrs["data-tshadow"] === "off" && store["nd_tshadow_v1"] === "off" && TS.get() === "off");
  TS.apply("bogus", true);
  t("非法档位回落 soft", attrs["data-tshadow"] === "soft");
}

/* (3) 接线与定点修复 */
t("设置页有文字阴影卡", appjs.indexOf("文字阴影") >= 0 && appjs.indexOf("tshadowbox") >= 0);
t("prefs 有 tshadowCardsHTML/setTShadowUI", prefs.indexOf("tshadowCardsHTML") >= 0 && prefs.indexOf("setTShadowUI") >= 0);
t("off 覆盖层在位(!important)", /html\[data-tshadow="off"\] \.seg-nar,[\s\S]*?text-shadow:none !important/.test(ui42));
t("strong 旁白覆盖(带 .bubble.segd 压过基线)", ui42.indexOf('html[data-tshadow="strong"] .bubble.segd .seg-nar') >= 0);
t("strong 浅色旁白是光晕版", ui42.indexOf('html[data-tshadow="strong"][data-theme="tianqing"] .bubble.segd .seg-nar') >= 0);
t("immstrip 固定浅字", /body\.chatmode\.immersive \.immstrip\{[^}]*color:#ddd5bf/.test(css));
t("resume-s 浅色主题换光晕", ui42.indexOf('html[data-theme="tianqing"] .resume-s') >= 0 && /data-theme="qiuxiang"\] \.resume-s\{\s*text-shadow:0 1px 2px rgba\(255,253,245/.test(ui42));
t("resume-s 浓档+浅色是强光晕不是黑影", ui42.indexOf('html[data-tshadow="strong"][data-theme="tianqing"] .resume-s') >= 0);
t("wirechip 深色主题浅字版", css.indexOf('html[data-theme="moye"] .wirechip.favor') >= 0 && css.indexOf('html[data-theme="jiangxia"] .wirechip.cg') >= 0);

console.log(`test_contrast: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
