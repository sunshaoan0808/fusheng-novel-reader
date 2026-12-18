/* P1-5 语义别名与三档材质，不允许另造色板。 */
const fs=require('fs'),vm=require('vm'),assert=require('assert');
let pass=0,fail=0;function t(n,f){try{f();pass++;}catch(e){fail++;console.error('FAIL',n,e.message);}}
const theme=fs.readFileSync('www/rp/theme.js','utf8'),css=fs.readFileSync('www/style.css','utf8'),world=fs.readFileSync('www/world.css','utf8');
const ctx={console,localStorage:{getItem:()=>null,setItem(){}},document:{documentElement:{style:{setProperty(){}},setAttribute(){},removeAttribute(){}}}};vm.createContext(ctx);vm.runInContext(theme,ctx);
t('15套各自有语义别名',()=>{assert.equal(ctx.RP_THEME.THEMES.length,15);for(const d of ctx.RP_THEME.THEMES){assert.equal(d.vars['--muted-on-card'],d.vars['--ink-dim']);assert.equal(d.vars['--ink-on-accent'],d.vars['--on-gold']);assert.equal(d.vars['--ink-on-image'],'var(--hero-ink)');}});
t('正文卡三档不碰设置结构',()=>assert.match(css,/\.card\{[^}]*border-radius:var\(--r\)[^}]*padding:var\(--sp-4\)[^}]*box-shadow:var\(--shadow-s\)/));
t('主入口大圆角阴影',()=>assert.match(css,/\.card--tap\{[^}]*border-radius:var\(--r-l\)[^}]*box-shadow:var\(--shadow\)/));
t('世界弹层统一',()=>{assert.match(world,/\.wob-card\{[^}]*border-radius:var\(--r-xl\)[^}]*box-shadow:var\(--shadow-sheet\)/);assert.match(world,/border-radius:var\(--r-xl\) var\(--r-xl\) 0 0/);});
t('meta与dim语义消费',()=>{assert.match(css,/\.card \.meta\{[^}]*color:var\(--muted-on-card\)/);assert.match(css,/\.dim\{[^}]*color:var\(--muted-on-card\)/);});
t('压图统计语义消费',()=>assert.match(css,/\.covermeta \.statline\{[^}]*color:var\(--ink-on-image\)/));
t('基础时长最终裁定',()=>{for(const [key,v] of [['press',90],['fade',160],['page',200],['message',180],['sheet-in',240],['sheet-out',180],['list',180]])assert.ok(css.includes(`--motion-${key}:${v}ms`));});
console.log(`ui_fix_p1_5: ${pass} pass, ${fail} fail`);process.exitCode=fail?1:0;
