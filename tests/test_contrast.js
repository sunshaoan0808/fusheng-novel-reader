/* 2026-11-23 对比度与文字阴影回归:
 * (1) 16 套主题全部文字令牌 vs 四个背景令牌 WCAG 对比度 >= 4.5(用户实报"有的看不清"后立的守卫);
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
  t("解析到 16 套主题", themes === 16);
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
  t("16 套主题都有 --on-gold", n === 16);
  t(`on-gold 对三种金填充 >= 4.5 (最差 ${worst.toFixed(2)} @ ${worstDesc})`, worst >= 4.5);
  t("theme apply 落 data-light", themeSrc.indexOf('setAttribute("data-light"') >= 0);
  t("金底规则走 var(--on-gold)", css.indexOf(".scenchip.on{background:var(--gold); border-color:var(--gold); color:var(--on-gold)") >= 0
    && css.indexOf(".povchip.on{background:var(--gold); border-color:var(--gold); color:var(--on-gold)") >= 0
    && ui42.indexOf(".resume-go{ background:var(--gold); color:var(--on-gold)") >= 0);
  t("tagchip/kindchip/pinedu 不再硬编码深底", css.indexOf("background:#241d12") < 0 && css.indexOf("background:var(--card2);border:1px solid var(--line);border-radius:var(--r-badge)") >= 0);
  t("povchip 未选中态用 --ink", /\.povchip\{[^}]*color:var\(--ink\);/.test(css));
  t("浅色用户气泡与细条覆盖在位", ui42.indexOf('html[data-light="1"] .msg.me .bubble') >= 0 && ui42.indexOf('html[data-light="1"] body.chatmode.immersive .immstrip{') >= 0);
}

/* (1d) .keyneed 徽标对比度守卫（2026-12-11 补）：未配 Key 段的置顶标记此前色值
 * 未纳入守卫，换令牌/换填色可能悄悄跌破 4.5。这里锁的是 ui42.css 里实际声明的
 * color/background 令牌对 × 16 套主题的合成比值，改任一侧都会变红。 */
{
  const km = /\.keyneed\{([\s\S]*?)\}/.exec(ui42);
  const decl = km ? km[1] : "";
  const fg = (/color:\s*var\((--[\w-]+)\)/.exec(decl) || [])[1] || "";
  const bg = (/background:\s*var\((--[\w-]+)\)/.exec(decl) || [])[1] || "";
  t(".keyneed 声明 on-gold × 金填充", fg === "--on-gold" && (bg === "--gold" || bg === "--gold-deep"));
  const re = /\{id:"(\w+)", name:"[^"]+",(?: light:true,)? wp:\{[^}]*\}, desc:"[^"]*",\s*vars:\{(.*?)\}\}/gs;
  let m, n = 0, worst = 99, worstDesc = "";
  while((m = re.exec(themeSrc))){
    const vars = {};
    for(const v of m[2].matchAll(/"(--[\w-]+)":"(#[0-9a-fA-F]{6})"/g)) vars[v[1]] = v[2];
    if(!fg || !bg || !vars[fg] || !vars[bg]) continue;
    n++;
    const r = ratio(vars[fg], vars[bg]);
    if(r < worst){ worst = r; worstDesc = `${m[1]} ${fg} on ${bg}`; }
  }
  t("16 套主题均解析到 keyneed 令牌对", n === 16);
  t(`.keyneed 对比度 >= 4.5 (最差 ${worst.toFixed(2)} @ ${worstDesc})`, worst >= 4.5);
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
t("wirechip 深色主题浅字版(按明暗判定, 新夜间皮肤自动覆盖)", css.indexOf('html:not([data-light="1"]) .wirechip.favor') >= 0 && css.indexOf('html:not([data-light="1"]) .wirechip.cg') >= 0 && css.indexOf('html:not([data-light="1"]) .stagechip') >= 0);

/* (4) 封面对比度（2026-12-13）：.charcover .big / .tag、.covermeta .n / .statline、
 * .bw-cover-default span 都把浅色字压在**图片**或 --card2 上。图片可能是纯白，浅色主题
 * 的 --card2 也近白，所以一律按**纯白底**算最差合成比（比任何真实照片都严），要求 >= 4.5。
 * 锁的是「声明里的 alpha 合成出来的实际比值」：把任一处底罩调淡/换回弱令牌，比值立刻
 * 掉线变红，而不是放宽断言。文字落在渐变的哪一段也一并锁死（名字在 38%~70% 段、
 * 统计行在 68% 以下）。 */
{
  const rule = re => { const m = css.match(re); return m ? m[1] : ""; };
  /* 调用点可能已带 -- 前缀（如正则捕获的 "--hero-ink"），统一剥掉再拼一个，避免 ---name */
  const tok = name => { name = String(name || "").replace(/^--/, "");
    const m = css.match(new RegExp("--" + name + "\\s*:\\s*([^;]+);")); return m ? m[1].trim() : ""; };
  const rgb = h => { const n = parseInt(String(h).slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const hex = a => "#" + a.map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
  const over = (fg, a, bg) => hex(fg.map((v, i) => v * a + bg[i] * (1 - a)));
  const WHITE = [255, 255, 255];
  /* "rgba(...) 38%" → {a, pos}；pos 缺省记 null。只认 background 声明里的渐变档：
   * text-shadow 的 rgba(0,0,0,.5) 也是 rgba()，混进来会把「最低档」错算成 .50。 */
  const stopsOf = decl => {
    const bg = /background\s*:\s*([^;]+)/.exec(String(decl))?.[1] || "";
    return [...bg.matchAll(/rgba\(([^)]+)\)\s*([\d.]+%)?/g)].map(m => {
      const p = m[1].split(",").map(Number);
      return { a: p.length > 3 ? p[3] : 1, pos: m[2] ? parseFloat(m[2]) : null };
    });
  };
  /* 浅字（可带自身 alpha）× 深罩 alpha × 纯白底 → 实际合成比 */
  const worst = (fgRgba, a) => {
    const fg = { rgb: fgRgba.rgb, a: fgRgba.a === undefined ? 1 : fgRgba.a };
    const bg = over(rgb("#0a0804"), a, WHITE);          /* 深罩压纯白 */
    const fg2 = over(fg.rgb, fg.a, rgb(bg));             /* 再让半透明字色与底混合 */
    return ratio(fg2, bg);
  };
  const lowest = (stops, band) => {
    const pick = stops.filter(s => !band || s.pos === null || s.pos >= band.from && s.pos <= band.to);
    return pick.reduce((m, s) => Math.min(m, s.a), 99);
  };
  /* 同时接受 #rgb/#rrggbb（令牌与 .tag/.n 的字色都是 hex）与 rgba() */
  const parseColor = s => {
    const m = /rgba?\(([^)]+)\)/.exec(s || "");
    if(m){ const p = m[1].split(",").map(Number);
      return { rgb: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 }; }
    const h = /#([0-9a-fA-F]{3,8})\b/.exec(s || "")?.[1];
    if(!h) return null;
    const full = h.length <= 4 ? h.slice(0, 3).split("").map(c => c + c).join("") : h.slice(0, 6);
    return { rgb: rgb("#" + full), a: 1 }; };

  /* 4.1 .charcover .big —— 44px 衬线浅字，原裸压在 --card2（浅色 ~1.1） */
  const bigRule = rule(/\.charcover \.big\{([\s\S]*?)\}/);
  const bigStops = stopsOf(bigRule);
  const bigFg = parseColor(/\.charcover \.big\{[\s\S]*?color:(rgba?\([^)]+\))/.exec(css)?.[1]);
  const bigA = lowest(bigStops);
  const bigRatio = bigFg ? worst(bigFg, bigA) : 0;
  t("封面 .big 有深罩且无透明端", /radial-gradient/.test(bigRule) && bigStops.length >= 2 && bigA >= 0.55);
  t(`封面 .big 浅字×罩>=4.5 (罩 .${String(Math.round(bigA * 100))} → ${bigRatio.toFixed(2)})`, bigRatio >= 4.5);

  /* 4.2 .charcover .tag —— 12px 小字芯片，走 --scrim-chip-strong */
  const tagRule = rule(/\.charcover \.tag\{([\s\S]*?)\}/);
  const tagTok = /background:var\((--scrim-[\w-]+)\)/.exec(tagRule)?.[1];
  const tagA = parseColor(tok(tagTok || "").replace("rgba", "rgba"))?.a || 0;
  const tagFg = parseColor(/#f5ecd8/.exec(tagRule)?.[0]);
  const tagRatio = tagFg ? worst(tagFg, tagA) : 0;
  t("角标 .tag 用加深芯片底 --scrim-chip-strong", tagTok === "--scrim-chip-strong");
  t(`角标 .tag 小字×罩>=4.5 (${tagTok} ${tagA} → ${tagRatio.toFixed(2)})`, tagRatio >= 4.5);

  /* 4.3 .covermeta 渐变：人名 .n 落在 38%~70% 段 */
  const metaRule = rule(/\.covermeta\{([\s\S]*?)\}/);
  const metaStops = stopsOf(metaRule);
  const nameA = lowest(metaStops, { from: 38, to: 100 });
  const nameFg = parseColor(/#fff6e3/.exec(css.slice(css.indexOf(".covermeta .n")))?.[0]);
  const nameRatio = nameFg ? worst(nameFg, nameA) : 0;
  t("封面 .covermeta 渐变四档齐全", /linear-gradient/.test(metaRule) && metaStops.length === 4);
  t(`人名 .n × 中段最差 >=4.5 (.${String(Math.round(nameA * 100))} → ${nameRatio.toFixed(2)})`, nameRatio >= 4.5);

  /* 4.4 .statline 落在 68% 以下那段，必须是主题无关的亮金 --hero-ink */
  const statDecl = rule(/\.covermeta \.statline\{([\s\S]*?)\}/);
  const statA = lowest(metaStops, { from: 68, to: 100 });
  const statFg = parseColor(tok("hero-ink"));
  const statRatio = statFg ? worst(statFg, statA) : 0;
  t("统计行用语义压图亮字（别用深金）", /color:var\(--ink-on-image\)/.test(statDecl) && /--ink-on-image:var\(--hero-ink\)/.test(css) && themeSrc.includes('d.vars["--ink-on-image"] = "var(--hero-ink)"'));
  t(`统计行 × 底部段 >=4.5 (.${String(Math.round(statA * 100))} → ${statRatio.toFixed(2)})`, statRatio >= 4.5);

  /* 4.5 .bw-cover-default span —— 书名压书封，居中 3 行以内恒在 >=58% 档 */
  const bwRule = rule(/\.bw-cover-default span\{([\s\S]*?)\}/);
  const bwStops = stopsOf(bwRule);
  const bwA = lowest(bwStops, { from: 0, to: 58 });
  const bwFg = parseColor(/color:var\((--[\w-]+)\)/.exec(bwRule)?.[1] ? tok(/color:var\((--[\w-]+)\)/.exec(bwRule)[1]) : "");
  const bwRatio = bwFg ? worst(bwFg, bwA) : 0;
  t("书名默认封面有深罩、文字区最淡档 >=.70", /radial-gradient/.test(bwRule) && bwStops.length >= 2 && bwA >= 0.7);
  t(`书名 × 文字区罩 >=4.5 (.${String(Math.round(bwA * 100))} → ${bwRatio.toFixed(2)})`, bwRatio >= 4.5);
  t("书名深罩边缘仍透图（最外档 <=.40，不拍成黑板）", Math.min(...bwStops.map(s => s.a)) <= 0.4);
}

/* (5) 顶栏对比度守卫（2026-12-13 审计：#topbar 透明压壁纸 → title 1.68~2.75 / sub 1.19·1.47~3.71）：
 * 底罩改 90% 主题 --topbar-bg（保留 backdrop 毛玻璃），#sub 11→12px 且 --ink-faint→--ink-dim。
 * 有效底色按「90% --topbar-bg + 10% --glow（壁纸透出）」算：title >= 3、sub >= 4.5。 */
{
  const hex2rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const rgbLum = rgb => {
    const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  };
  const ratioRgb = (fg, bg) => { const a = rgbLum(fg), b = rgbLum(bg); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
  const mix = (a, b, t) => a.map((v, i) => Math.round(v * t + b[i] * (1 - t)));
  const topbar = /#topbar\{([\s\S]*?)\}/.exec(css)?.[1] || "";
  t("顶栏有 90% 主题底罩（不再压透明壁纸）", /background:color-mix\(in srgb,var\(--topbar-bg\) 90%,transparent\)/.test(topbar));
  t("顶栏毛玻璃保留（backdrop-filter）", /backdrop-filter:var\(--mat-chrome\)/.test(topbar));
  const sub = /#sub\{([\s\S]*?)\}/.exec(css)?.[1] || "";
  t("#sub 12px", /font-size:calc\(12px \* var\(--fs\)\)/.test(sub));
  t("#sub 用 --ink-dim", /color:var\(--ink-dim\)/.test(sub));
  const re2 = /\{id:"(\w+)", name:"[^"]+",(?: light:true,)? wp:\{[^}]*\}, desc:"[^"]*",\s*vars:\{(.*?)\}\}/gs;
  let m2, n2 = 0, wTitle = 99, wSub = 99, wdT = "", wdS = "";
  while((m2 = re2.exec(themeSrc))){
    const v = {};
    for(const vm3 of m2[2].matchAll(/"(--[\w-]+)":"(#[0-9a-fA-F]{6})"/g)) v[vm3[1]] = vm3[2];
    if(!v["--topbar-bg"] || !v["--glow"] || !v["--gold-soft"] || !v["--ink-dim"]) continue;
    n2++;
    const eff = mix(hex2rgb(v["--topbar-bg"]), hex2rgb(v["--glow"]), 0.90);
    const rt = ratioRgb(hex2rgb(v["--gold-soft"]), eff);
    const rs = ratioRgb(hex2rgb(v["--ink-dim"]), eff);
    if(rt < wTitle){ wTitle = rt; wdT = m2[1]; }
    if(rs < wSub){ wSub = rs; wdS = m2[1]; }
  }
  t("顶栏对比度：解析到 16 套主题", n2 === 16);
  t(`#title 对底罩 >= 3 (最差 ${wTitle.toFixed(2)} @ ${wdT})`, wTitle >= 3);
  t(`#sub 对底罩 >= 4.5 (最差 ${wSub.toFixed(2)} @ ${wdS})`, wSub >= 4.5);
}

console.log(`test_contrast: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
