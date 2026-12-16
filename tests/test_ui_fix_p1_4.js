/* P1-4 等待节奏：虚拟时钟验证快请求、120ms、8s、重试与迟到请求。 */
const fs=require('fs'), vm=require('vm'), assert=require('assert');
const src=fs.readFileSync('www/js/app_rundata.js','utf8');
let now=0, next=0, jobs=new Map(), shown=[], removed=0, retries=0, nav=1;
const ctx={console, window:{}, view:{innerHTML:'原页面',children:[{}]},
 document:{getElementById:()=>null},
 setTimeout:(f,ms)=>{jobs.set(++next,{f,at:now+ms});return next;},clearTimeout:id=>jobs.delete(id),
 __navToken:()=>nav,__navStale:tok=>tok!==nav, esc:String};
vm.createContext(ctx);vm.runInContext(src,ctx);
ctx.runLoadPillShow=(text,retry)=>shown.push({text,retry});ctx.runLoadPillOff=()=>removed++;
function advance(ms){now+=ms;for(const [id,j] of [...jobs])if(j.at<=now){jobs.delete(id);j.f();}}
let pass=0;function t(name,fn){try{fn();pass++;}catch(e){console.error(name,e.message);process.exitCode=1;}}
t('提供等待控制器',()=>assert.equal(typeof ctx.uiLoadBegin,'function'));
if(typeof ctx.uiLoadBegin==='function'){
 let end=ctx.uiLoadBegin(()=>retries++,3);advance(119);
 t('119ms保留上一屏且无浮层',()=>{assert.equal(ctx.view.innerHTML,'原页面');assert.equal(shown.length,0);});
 end();advance(9000);t('快请求取消全部计时器',()=>assert.equal(shown.length,0));
 end=ctx.uiLoadBegin(()=>retries++,3);advance(120);
 t('120ms显示等待状态',()=>assert.equal(shown.length,1));advance(7880);
 t('8s提供明确重试',()=>{assert.match(shown.at(-1).text,/仍在加载/);assert.equal(typeof shown.at(-1).retry,'function');});
 shown.at(-1).retry();t('重试作废旧请求并复用入口',()=>{assert.equal(retries,1);assert.equal(end.current(),false);});
 end=ctx.uiLoadBegin(()=>{},3);nav++;advance(9000);
 t('切页不挂旧等待态',()=>assert.equal(end.current(),false));end();
 ctx.view.innerHTML='';ctx.view.children=[];
 end=ctx.uiLoadBegin(()=>{},4);t('冷入口立即预留骨架尺寸',()=>assert.match(ctx.view.innerHTML,/ui-load-shell/));end();
}
t('骨架统一card2和line',()=>{const css=fs.readFileSync('www/style.css','utf8');assert.match(css,/\.skel\{[^}]*background:var\(--card2\)/);assert.match(css,/\.skelwrap \.skel\{[^}]*border:1px solid var\(--line\)/);});
console.log(`ui_fix_p1_4: ${pass}/9`);
