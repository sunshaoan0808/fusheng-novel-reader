'use strict';
const fs=require('fs'), assert=require('assert'), path=require('path'), cp=require('child_process');
const read=f=>{ if(process.env.ANIMATION_BASELINE_REF){ const r=cp.spawnSync('git',['show',process.env.ANIMATION_BASELINE_REF+':www/'+f],{encoding:'utf8'}); return r.status===0?r.stdout:''; } return fs.readFileSync(path.join(__dirname,'../www',f),'utf8'); };
const style=read('style.css'), ui=read('ui42.css'), core=read('js/app_core.js'), prefs=read('js/app_prefs.js'), gate=read('motion.css'), helper=read('rp/motion.js');
function keyframes(css,name){const start=css.indexOf('@keyframes '+name);if(start<0)return '';let i=css.indexOf('{',start),depth=1,j=i+1;for(;j<css.length&&depth;j++){if(css[j]==='{')depth++;if(css[j]==='}')depth--;}return css.slice(i+1,j-1);}
let failed=0;
function check(name, fn){try{assert(fn(),name);console.log('PASS '+name);}catch(e){failed++;console.log('FAIL '+name);}}
check('快赢1',()=>!ui.includes('#inkfx') && !read('js/app_ui.js').includes('new MutationObserver') && ui.includes('translateY(4px)') && ui.includes('.page-enter'));
check('快赢2',()=>!ui.includes('animation:segin') && style.includes('translateY(6px)') && prefs.includes('__motionSeenMessages'));
check('快赢3',()=>prefs.includes('__twSettledMid = TW.mid') && style.includes('.msg.msg-noanim') && !ui.includes('animation:segin'));
check('快赢4',()=>style.includes('pushpop calc(var(--dur-ui)') && !style.includes('cubic-bezier(.2,1.4'));
check('快赢5',()=>read('index.html').indexOf('motion.css') > read('index.html').indexOf('world.css') && gate.includes('*::after') && gate.includes('animation-delay:0s !important') && gate.includes('prefers-reduced-motion:reduce'));
check('快赢6',()=>!style.includes('animation:skelsh') && style.includes('shimmer calc(var(--dur-shimmer) * var(--anim-mult,1)) linear infinite'));
check('快赢7',()=>/\.optbtn, #mainnav button, \.wh-seg-b\{transition:transform/.test(gate));
check('快赢8',()=>style.includes('html:is([data-motion="fluid"],[data-motion="vivid"]) #view > .page-enter .chargrid') && (style.match(/charcard:nth-child\(4\)\{animation-delay/g)||[]).length===1);
check('快赢9',()=>helper.includes('cancelAnimationFrame') && helper.includes('requestAnimationFrame(()=>{ t.frame = requestAnimationFrame(show)') && read('js/app_msgmenu.js').includes('openAnimated(sh'));
check('快赢10',()=>!core.includes('__setNavDir') && !core.includes('data-navdir'));
const cssFiles=['style.css','ui42.css','world.css','study.css','rp/soul_warm.css','motion.css'];
check('中改1',()=>['--dur-tap:110ms','--dur-micro:180ms','--dur-ui:260ms','--dur-mood:520ms','--press-sm:scale(0.95)','--press-lg:scale(0.98)'].every(x=>style.includes(x)) && read('DESIGN.md').includes('cubic-bezier(0.4,0,1,1)') && cssFiles.every(f=>{
 const css=read(f).replace(/\/\*[\s\S]*?\*\//g,'');
 return [...css.matchAll(/\b(?:animation|transition|animation-duration|animation-delay)\s*:([^;}]+)/g)].every(m=>m[1].includes('none') || m[1].includes('--anim-mult') || m[1].includes('--dur-hint') || /^(?:0s|0ms)\s*!important$/.test(m[1]));
}));
check('中改2',()=>helper.includes('transitionend') && helper.includes('wait+50') && helper.includes('reduced() ? 0 : duration(el)') && helper.includes('cancel(el); el.inert = true') && ['js/app_saves.js','js/app_chat_settings.js','js/app_plotline.js','js/app_quickcfg.js','rp/soul_warm.js'].every(f=>read(f).includes('unmountModal')) && gate.includes('--dur-micro') && gate.includes('--ease-exit'));
check('中改3',()=>style.includes('.pswitch.on::after{transform:translateX(22px)') && style.includes('.rd-tot i{width:100%;transform-origin:left;transform:scaleX(0)') && /\.rd-tot i\{[^}]*transition:none/.test(style) && read('js/app_reader.js').includes('tot.style.transform = "scaleX(') && !read('js/app_tts.js').includes('fg.style.width') && read('js/app_chat_hud.js').includes('scaleX(${pct/100})') && read('app.js').includes('scaleX(${pct/100})'));
check('中改4',()=>!keyframes(ui,"polaroidDevelop").includes("filter:") && !["pw-ink","keyfocusPulse"].some(n=>keyframes(ui,n).includes("box-shadow:")) && ui.includes('background:rgba(243,236,220,.92)') && ui.includes('.setcard.keyfocus::after{content:""') && ui.includes('polaroidDevelop calc(var(--dur-mood)'));
check('中改5',()=>prefs.includes('accumulator +=') && prefs.includes('Math.floor(accumulator / 45)') && prefs.includes('cancelAnimationFrame(TW.timer)') && !prefs.includes('TW.timer = setInterval') && prefs.includes('let followIntent = chatNearBottom()') && prefs.includes('previousTop - 1') && read('js/app_plotline.js').includes('const follow = chatNearBottom();') && read('js/app_plotline.js').includes('chatSegHTML(liveHTML)') && !read('js/app_plotline.js').includes('el.textContent = __liveText') && prefs.includes('visibilitychange'));
check('中改6',()=>read('js/app_chat_settings.js').includes('el.classList.toggle("asst-chrome-away", on)') && read('js/app_chat_settings.js').includes('getBoundingClientRect().top') && read('js/app_chat_settings.js').includes('info.msgs.scrollTop = targetST') && style.includes('asst_head.asst-chrome-away') && style.includes('display:none') && !read('js/app_chat_settings.js').includes('el.style.height = "0px"') && style.includes('.msgtools{ display:flex; opacity:0; visibility:hidden') && !/transition:max-height/.test(style));
check('中改7',()=>prefs.includes('RP_MOTION.speedDef(RP_MOTION.get().speed).mult') && prefs.includes('if(still() || __wireAnimated.has(key))') && gate.includes('html:root body :is(*,#motion-reduce-priority)') && gate.includes('html:root[data-motion="still"]'));
console.log(`${17-failed}/17 animation audit items passed`);
process.exitCode=failed?1:0;
