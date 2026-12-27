const {env,assert,fs}=require('./anyp2_helpers.cjs');
const src=fs.readFileSync('www/js/app_chat_settings.js','utf8');
const code=src.slice(src.indexOf('  function attempt('),src.indexOf('  function isEmpty('));
(async()=>{for(const mode of ['ok','error','timeout','sync']){
const ctrl=new AbortController();let adds=0,removes=0, timer;
const add=ctrl.signal.addEventListener.bind(ctrl.signal),remove=ctrl.signal.removeEventListener.bind(ctrl.signal);
ctrl.signal.addEventListener=(...a)=>{adds++;add(...a)};ctrl.signal.removeEventListener=(...a)=>{removes++;remove(...a)};
const c=env([],{ctrl,stallMs:()=>10,setTimeout:f=>(timer=f,1),clearTimeout:()=>{}}); require('vm').runInContext(code+'\nthis.attempt=attempt;',c);
const p=c.attempt(()=>mode==='sync'?(()=>{throw Error('sync')})():mode==='timeout'?new Promise(()=>{}):mode==='error'?Promise.reject(Error('err')):Promise.resolve('ok'));
if(mode==='timeout')timer();try{await p}catch(e){} assert.equal(adds,removes,mode);
}console.log('P2-04 pass')})().catch(e=>{console.error(e);process.exit(1)});
